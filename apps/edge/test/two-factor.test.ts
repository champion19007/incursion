// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- tries must be counted in order */

// Two-factor sign-in (Profile > Security): src/auth/totp.ts, auth-do.ts checkCode, index.ts.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { LOGIN_FAILURE_LIMIT, LOGIN_LOCK_SECONDS } from "../src/auth/auth-do";
import { authStub } from "../src/auth/stub";
import { matchTotp, newRecoveryCode, RECOVERY_CODE_COUNT, totpCode, totpStepAt } from "../src/auth/totp";
import { call, callJson, capturedMagicToken, signup } from "./helpers";

const PASSWORD = "a-strong-password";
const KEY = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const PATH = "/api/auth/two-factor";

const sql = (query: string, ...bindings: unknown[]) =>
  runInDurableObject(authStub(env), (_instance, state) => state.storage.sql.exec(query, ...bindings).toArray());

// The clock stands still in the middle of a step, so no code runs out during a test.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Math.floor(Date.now() / 30_000) * 30_000 + 15_000 });
});
afterAll(() => {
  vi.useRealTimers();
});

/** The app's code now, or `later` steps on. The server takes one step either side of the time. */
const appCode = (later = 0) => totpCode(KEY, totpStepAt(Date.now() / 1000) + later);
/** Six digits that none of the codes around now use. */
const wrongCode = async () => {
  const near = await Promise.all([-2, -1, 0, 1, 2].map(appCode));
  return ["000000", "111111", "222222", "333333", "444444", "555555"].find((code) => !near.includes(code))!;
};

const person = async (label: string) => {
  const user = await signup(label, PASSWORD);
  await sql("UPDATE users SET born_verified = 1 WHERE id = ?", user.id);
  return user;
};
const turnOn = (token: string, changes: Record<string, unknown> = {}) =>
  appCode(-1).then((code) =>
    callJson<{ recoveryCodes: string[]; error?: string }>(PATH, {
      token,
      body: { key: KEY, code, password: PASSWORD, ...changes },
    })
  );
/** Someone who has it on. The code before the current one turned it on, so the current one is unused. */
const protectedPerson = async (label: string) => {
  const user = await person(label);
  const { status, body } = await turnOn(user.token);
  expect(status).toBe(201);
  return { ...user, recoveryCodes: body.recoveryCodes };
};
const logIn = (email: string, code?: string, password = PASSWORD) =>
  callJson<{ token?: string; error?: string }>("/api/auth/login", { body: { email, password, code } });
const sessionCount = async (userId: string) =>
  (await sql("SELECT count(*) AS n FROM sessions WHERE user_id = ?", userId))[0]!.n;

describe("authenticator codes", () => {
  it("match RFC 6238's SHA-1 examples (their last six digits)", async () => {
    // The RFC's secret is the text 12345678901234567890, which is KEY in base32.
    const examples = { 59: "287082", 1111111109: "081804", 1234567890: "005924", 20000000000: "353130" };
    for (const [time, code] of Object.entries(examples))
      expect(await totpCode(KEY, totpStepAt(Number(time)))).toBe(code);
  });

  it("are taken one step early or late, not two", async () => {
    const code = await totpCode(KEY, 100);
    expect(await Promise.all([98, 99, 100, 101, 102].map((step) => matchTotp(KEY, code, step * 30)))).toEqual([
      null,
      100,
      100,
      100,
      null,
    ]);
  });

  it("recovery codes are 16 letters and digits in groups of four", () => {
    expect(newRecoveryCode()).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
  });
});

describe("turning two-factor sign-in on", () => {
  it("needs the password and a right code, and keeps the key sealed and the recovery codes hashed", async () => {
    const user = await person("tf-on");
    expect((await turnOn(user.token, { password: "not-my-password" })).body.error).toBe("current_password_required");
    expect((await turnOn(user.token, { code: await wrongCode() })).body.error).toBe("invalid_code");
    expect((await turnOn(user.token, { key: "SHORT" })).body.error).toBe("invalid_key");
    expect((await callJson(PATH, { token: user.token })).body).toEqual({
      on: false,
      recoveryCodesLeft: 0,
      emailProved: true,
    });
    expect((await logIn(user.email)).status).toBe(200);

    const { status, body } = await turnOn(user.token);
    expect(status).toBe(201);
    expect(new Set(body.recoveryCodes).size).toBe(RECOVERY_CODE_COUNT);
    expect((await callJson(PATH, { token: user.token })).body).toMatchObject({
      on: true,
      recoveryCodesLeft: RECOVERY_CODE_COUNT,
    });
    expect((await turnOn(user.token)).body.error).toBe("already_on");

    const stored = JSON.stringify([
      await sql("SELECT * FROM two_factor WHERE user_id = ?", user.id),
      await sql("SELECT * FROM recovery_codes WHERE user_id = ?", user.id),
    ]);
    expect(stored).toContain('"sealed_key":"v2.');
    for (const secret of [KEY, ...body.recoveryCodes, ...body.recoveryCodes.map((code) => code.replaceAll("-", ""))])
      expect(stored).not.toContain(secret);
  });

  it("is refused until the address is proved, so a stranger cannot lock its owner out", async () => {
    const stranger = await signup("tf-stranger", PASSWORD);
    expect(await turnOn(stranger.token)).toMatchObject({ status: 409, body: { error: "email_not_proved" } });
    // The owner still takes the account over with an email link.
    await call("/api/auth/magic-link", { body: { email: stranger.email } });
    const token = await capturedMagicToken(stranger.email);
    expect((await call("/api/auth/magic-link/verify", { body: { token } })).status).toBe(200);
  });

  it("is not open to API tokens", async () => {
    const user = await person("tf-api");
    const made = await callJson<{ token: string }>("/api/users/api-tokens", {
      token: user.token,
      body: { label: "x" },
    });
    expect((await turnOn(made.body.token)).status).toBe(403);
    expect((await call(PATH, { token: made.body.token })).status).toBe(403);
  });
});

describe("signing in with two-factor on", () => {
  it("asks for a code after the right password, and makes no session until it is right", async () => {
    const user = await protectedPerson("tf-login");
    const before = await sessionCount(user.id);
    const asked = await call("/api/auth/login", { body: { email: user.email, password: PASSWORD } });
    expect(asked.status).toBe(401);
    expect(await asked.json()).toMatchObject({ error: "two_factor_required" });
    expect(asked.headers.get("set-cookie")).toBeNull();
    expect((await logIn(user.email, await wrongCode())).body.error).toBe("invalid_code");
    // A wrong password does not say that the account has two-factor sign-in.
    expect((await logIn(user.email, undefined, "not-my-password")).body.error).toBe("invalid_credentials");
    expect(await sessionCount(user.id)).toBe(before);

    const signedIn = await logIn(user.email, await appCode());
    expect(signedIn.status).toBe(200);
    expect((await call("/api/auth/me", { token: signedIn.body.token! })).status).toBe(200);
  });

  it("takes each code once, also when it is sent twice at the same moment", async () => {
    const user = await protectedPerson("tf-replay");
    // The code that turned it on is used up too.
    expect((await logIn(user.email, await appCode(-1))).body.error).toBe("invalid_code");
    const code = await appCode();
    const both = await Promise.all([logIn(user.email, code), logIn(user.email, code)]);
    expect(both.map((result) => result.status).toSorted()).toEqual([200, 400]);
    expect((await logIn(user.email, code)).body.error).toBe("invalid_code");
    expect((await logIn(user.email, await appCode(1))).status).toBe(200);
  });

  it("takes a recovery code once, however it is typed", async () => {
    const user = await protectedPerson("tf-recovery");
    const [first, second] = user.recoveryCodes as [string, string];
    expect((await logIn(user.email, first)).status).toBe(200);
    expect((await logIn(user.email, first)).body.error).toBe("invalid_code");
    expect((await logIn(user.email, ` ${second.toLowerCase().replaceAll("-", " ")} `)).status).toBe(200);
    expect((await callJson(PATH, { token: user.token })).body).toMatchObject({
      recoveryCodesLeft: RECOVERY_CODE_COUNT - 2,
    });
    const other = await protectedPerson("tf-recovery-other");
    expect((await logIn(other.email, user.recoveryCodes[2])).body.error).toBe("invalid_code");
  });

  it("asks after an email link too, which still works once the code is right", async () => {
    const user = await protectedPerson("tf-link");
    await call("/api/auth/magic-link", { body: { email: user.email } });
    const token = await capturedMagicToken(user.email);
    const open = (code?: string) =>
      callJson<{ error?: string }>("/api/auth/magic-link/verify", { body: { token, code } });
    const before = await sessionCount(user.id);
    expect(await open()).toMatchObject({ status: 401, body: { error: "two_factor_required" } });
    expect((await open(await wrongCode())).body.error).toBe("invalid_code");
    expect(await sessionCount(user.id)).toBe(before);
    expect((await open(await appCode())).status).toBe(200);
    expect((await open(await appCode(1))).body.error).toBe("invalid_or_expired_link");
  });

  it("stops after too many wrong codes, across both ways in, even for a right one", async () => {
    const user = await protectedPerson("tf-limit");
    const wrong = await wrongCode();
    await call("/api/auth/magic-link", { body: { email: user.email } });
    const token = await capturedMagicToken(user.email);
    for (let i = 0; i < LOGIN_FAILURE_LIMIT; i++) {
      // The right password in between must not start the count again.
      const { body } =
        i % 2 === 0
          ? await logIn(user.email, wrong)
          : await callJson("/api/auth/magic-link/verify", { body: { token, code: wrong } });
      expect(body.error).toBe("invalid_code");
    }
    const code = await appCode();
    expect(await logIn(user.email, code)).toMatchObject({ status: 429, body: { error: "too_many_attempts" } });
    expect((await call("/api/auth/magic-link/verify", { body: { token, code } })).status).toBe(429);
    expect((await call(`${PATH}/turn-off`, { token: user.token, body: { code } })).status).toBe(429);
    vi.setSystemTime(Date.now() + LOGIN_LOCK_SECONDS * 1000);
    expect((await logIn(user.email, await appCode())).status).toBe(200);
  });

  it("leaves Google, GitHub and GitLab to their own second step", async () => {
    const user = await protectedPerson("tf-provider");
    const input = { email: user.email, name: "Pat", allowSignup: false, clientIp: crypto.randomUUID() };
    expect(await authStub(env).signInWithGoogle(input)).toMatchObject({ ok: true });
    expect(await authStub(env).signInWithProvider(input, "github")).toMatchObject({ ok: true });
    expect(await authStub(env).signInWithProvider(input, "gitlab")).toMatchObject({ ok: true });
  });
});

describe("turning two-factor sign-in off", () => {
  it("needs a code, then the password alone is enough again", async () => {
    const user = await protectedPerson("tf-off");
    const turnOff = (body: Record<string, unknown>) => call(`${PATH}/turn-off`, { token: user.token, body });
    expect((await turnOff({})).status).toBe(401);
    expect((await turnOff({ password: PASSWORD })).status).toBe(401);
    expect((await turnOff({ code: await wrongCode() })).status).toBe(400);
    expect((await logIn(user.email)).status).toBe(401);
    expect((await turnOff({ code: await appCode() })).status).toBe(204);
    expect((await logIn(user.email)).status).toBe(200);
    expect(await sql("SELECT 1 FROM recovery_codes WHERE user_id = ?", user.id)).toEqual([]);
  });

  it("takes a recovery code from someone who lost their app", async () => {
    const user = await protectedPerson("tf-off-recovery");
    const response = await call(`${PATH}/turn-off`, { token: user.token, body: { code: user.recoveryCodes[0] } });
    expect(response.status).toBe(204);
    expect((await logIn(user.email)).status).toBe(200);
  });

  it("can be done by an instance admin for someone locked out, but not for themselves", async () => {
    const user = await protectedPerson("tf-locked-out");
    const admin = await person("tf-admin");
    const reset = (token: string, email: string) => callJson("/api/admin/two-factor/reset", { token, body: { email } });
    expect((await reset(admin.token, user.email)).status).toBe(403);

    await sql("UPDATE users SET is_instance_admin = 1 WHERE id = ?", admin.id);
    const { token } = (await logIn(admin.email)).body as { token: string };
    expect((await reset(token, admin.email)).body).toMatchObject({ error: "own_account" });
    expect((await reset(token, user.email)).status).toBe(200);
    expect((await reset(token, user.email)).status).toBe(404);
    // They still need their password.
    expect((await logIn(user.email, undefined, "not-my-password")).status).toBe(401);
    expect((await logIn(user.email)).status).toBe(200);
  });
});
