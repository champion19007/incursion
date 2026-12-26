// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Push notifications: who gets one, what the push service is sent, and when a subscription goes.
// The push service is a stand-in; each test browser decrypts its messages as a real one does.

import { createExecutionContext, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authStub } from "../src/auth/stub";
import worker from "../src/index";
import { ROLE } from "../src/workspace/permissions";
import { call, callJson, ORIGIN, signup, type TTestUser } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

const PUSH = "/api/users/me/push";

const bytes = (text: string) => new TextEncoder().encode(text);
const base64url = (data: Uint8Array | ArrayBuffer) => Buffer.from(data as ArrayBuffer).toString("base64url");

const hkdf = async (key: BufferSource, salt: BufferSource, info: BufferSource, length: number) =>
  crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    await crypto.subtle.importKey("raw", key, "HKDF", false, ["deriveBits"]),
    length * 8
  );

/** A browser's side of web push: its subscription, and how it opens a message (RFC 8291, RFC 8188). */
const newBrowser = async () => {
  const keys = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const publicKey = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const subscription = {
    endpoint: `https://push.example.com/${uuid()}`,
    keys: { p256dh: base64url(publicKey), auth: base64url(auth) },
  };
  const open = async (body: Uint8Array) => {
    const salt = body.slice(0, 16);
    const senderKey = body.slice(21, 86);
    const sender = await crypto.subtle.importKey("raw", senderKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
    // "public" is spelled $public in the Workers types only.
    const algorithm = { name: "ECDH", public: sender } as unknown as SubtleCryptoDeriveKeyAlgorithm;
    const secret = await crypto.subtle.deriveBits(algorithm, keys.privateKey, 256);
    const input = await hkdf(secret, auth, Buffer.concat([bytes("WebPush: info\0"), publicKey, senderKey]), 32);
    const key = await hkdf(input, salt, bytes("Content-Encoding: aes128gcm\0"), 16);
    const iv = await hkdf(input, salt, bytes("Content-Encoding: nonce\0"), 12);
    const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
    const padded = Buffer.from(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aes, body.slice(86)));
    return JSON.parse(padded.subarray(0, padded.lastIndexOf(2)).toString()) as Record<string, string>;
  };
  return { subscription, open };
};

type TBrowser = Awaited<ReturnType<typeof newBrowser>>;
type TProject = Awaited<ReturnType<typeof setupProject>>;

/** What the stand-in push service received, and what it answers. */
let received: { url: string; headers: Headers; body: Uint8Array; redirect: string | undefined }[] = [];
let answer = 201;

beforeEach(() => {
  received = [];
  answer = 201;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    received.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: new Uint8Array(await new Response(init?.body).arrayBuffer()),
      redirect: init?.redirect,
    });
    return new Response(null, { status: answer });
  });
});
afterEach(() => vi.restoreAllMocks());

const subscribe = async (user: Pick<TTestUser, "token">, browser?: TBrowser) => {
  const used = browser ?? (await newBrowser());
  const response = await call(PUSH, { method: "PUT", token: user.token, body: used.subscription });
  expect(response.status).toBe(204);
  return used;
};

const isOn = async (user: Pick<TTestUser, "token">) => (await callJson(PUSH, { token: user.token })).body.on;

const logIn = async (user: TTestUser) =>
  (await callJson<{ token: string }>("/api/auth/login", { body: { email: user.email, password: "a-strong-password" } }))
    .body;

const comment = async (p: TProject, actor: TTestUser, itemId: string, text = "Hi") =>
  expectCommitted(
    await p.run(actor, op("comment", "create", uuid(), { work_item_id: itemId, body_html: `<p>${text}</p>` }))
  );

/** Waits until these messages have arrived, and any others have had time to. */
const expectPushedTo = async (...browsers: TBrowser[]) => {
  await vi.waitFor(() => expect(received.length).toBeGreaterThanOrEqual(browsers.length));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(received.map((r) => r.url).toSorted()).toEqual(browsers.map((b) => b.subscription.endpoint).toSorted());
};

const subscriptionRows = () =>
  runInDurableObject(authStub(env), (_instance, state) =>
    state.storage.sql.exec<{ endpoint: string }>("SELECT endpoint FROM push_subscriptions").toArray()
  );
const isKept = async (browser: TBrowser) =>
  (await subscriptionRows()).some((row) => row.endpoint === browser.subscription.endpoint);

describe("who gets a push", () => {
  it("pushes a new notification to every browser of its receiver, and to nobody else", async () => {
    const p = await setupProject();
    const desktop = await subscribe(p.member2);
    const phone = await subscribe(await logIn(p.member2));
    await subscribe(p.member);
    await subscribe(p.outsider);
    const { itemId } = await p.createItem(p.member, { name: "Card payments" });
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { assignee_ids: [p.member2.id] })));

    await expectPushedTo(desktop, phone);
    const toPhone = received.find((r) => r.url === phone.subscription.endpoint)!;
    expect(await phone.open(toPhone.body)).toEqual({
      title: p.workspace.name,
      body: "owner assigned you ALP-1 Card payments",
      url: `/${p.workspace.slug}/browse/ALP-1/`,
    });
    // Only that browser can read it.
    await expect(desktop.open(toPhone.body)).rejects.toThrow();
  });

  it("signs the message with the server's key and follows no redirect", async () => {
    const p = await setupProject();
    const browser = await subscribe(p.member2);
    const { itemId } = await p.createItem(p.member2);
    await comment(p, p.member, itemId);
    await expectPushedTo(browser);

    const { headers, redirect } = received[0]!;
    expect(redirect).toBe("manual");
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(headers.get("ttl")).toBe("86400");
    const [, token, key] = /^(?:WebPush |vapid t=)([^,]+)(?:, ?k=(.+))?$/i.exec(headers.get("authorization")!)!;
    expect(key).toBe(env.VAPID_PUBLIC_KEY);
    const [head, claims, signature] = token!.split(".");
    // No "iat": a push service refuses one that is ahead of its own clock.
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toEqual({
      aud: "https://push.example.com",
      exp: expect.any(Number),
      sub: env.APP_ORIGIN,
    });
    const publicKey = await crypto.subtle.importKey(
      "raw",
      Buffer.from(env.VAPID_PUBLIC_KEY!, "base64url"),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"]
    );
    expect(
      await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        publicKey,
        Buffer.from(signature!, "base64url"),
        bytes(`${head}.${claims}`)
      )
    ).toBe(true);
  });

  it("leaves out the kinds a person turned off", async () => {
    const p = await setupProject();
    const browser = await subscribe(p.member2);
    const { itemId } = await p.createItem(p.member2);
    await callJson("/api/auth/email-preferences", {
      token: p.member2.token,
      method: "PATCH",
      body: { comment: false },
    });
    await comment(p, p.member, itemId);
    const [state] = await p.sql("SELECT id FROM states WHERE project_id = ? AND state_group = 'started'", p.projectId);
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { state_id: state!.id })));

    await expectPushedTo(browser);
    expect((await browser.open(received[0]!.body)).body).toMatch(/^owner moved ALP-1 Item to /);
  });

  it("does not push to someone who lost access to the project or the workspace", async () => {
    const p = await setupProject();
    const removed = await subscribe(p.member2);
    const joining = { project_id: p.projectId, user_id: p.outsider.id, role: ROLE.MEMBER };
    expectCommitted(await p.run(p.member, op("project_member", "create", uuid(), joining)));
    const { itemId } = await p.createItem(p.member, { assignee_ids: [p.member2.id, p.outsider.id] });
    await expectPushedTo(removed);
    received = [];

    const kept = await subscribe(p.outsider);
    const [membership] = await p.sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      p.projectId,
      p.member2.id
    );
    expectCommitted(await p.run(p.member, op("project_member", "delete", String(membership!.id))));
    await comment(p, p.member, itemId);
    await expectPushedTo(kept);
    received = [];

    const left = await call(`/api/workspaces/${p.workspace.slug}/members/${p.outsider.id}`, {
      method: "DELETE",
      token: p.admin.token,
    });
    expect(left.ok).toBe(true);
    await comment(p, p.member, itemId);
    await expectPushedTo();
  });

  it("pushes intake requests, which have no choice in the settings", async () => {
    const p = await setupProject();
    const browser = await subscribe(p.member);
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { inbox_view: true })));
    const { itemId } = await p.createItem(p.member2, { name: "Export fails" });
    expectCommitted(await p.run(p.member2, op("intake_item", "create", uuid(), { work_item_id: itemId })));
    await expectPushedTo(browser);
    expect((await browser.open(received[0]!.body)).body).toBe("member2 filed a request: ALP-1 Export fails");
  });
});

describe("a push subscription", () => {
  it.each([404, 410])("is removed when the push service answers %i", async (status) => {
    const p = await setupProject();
    const browser = await subscribe(p.member2);
    const { itemId } = await p.createItem(p.member2);
    answer = status;
    await comment(p, p.member, itemId);
    await vi.waitFor(async () => expect(await isOn(p.member2)).toBe(false));
    expect(await isKept(browser)).toBe(false);
  });

  it("is kept when the push service has a problem", async () => {
    const p = await setupProject();
    const browser = await subscribe(p.member2);
    const { itemId } = await p.createItem(p.member2);
    answer = 503;
    await comment(p, p.member, itemId);
    await expectPushedTo(browser);
    expect(await isOn(p.member2)).toBe(true);
  });

  it("belongs to one session: it goes when that is signed out or ended, and another's stays", async () => {
    const user = await signup("sessions");
    const other = await logIn(user);
    const third = await logIn(user);
    const signedOut = await subscribe(user);
    const ended = await subscribe(other);
    const kept = await subscribe(third);
    await call("/api/auth/logout", { method: "POST", token: user.token });
    expect([await isKept(signedOut), await isKept(ended), await isKept(kept)]).toEqual([false, true, true]);
    // "Sign out everywhere else", from the third session.
    expect((await call("/api/auth/sessions/revoke-others", { method: "POST", token: third.token })).ok).toBe(true);
    expect([await isKept(ended), await isKept(kept)]).toEqual([false, true]);
    expect((await call(PUSH, { method: "DELETE", token: third.token })).status).toBe(204);
    expect(await isKept(kept)).toBe(false);
  });

  it("goes with the account", async () => {
    const user = await signup("leaver");
    const browser = await subscribe(user);
    const deleted = await call("/api/users/me", { method: "DELETE", token: user.token });
    expect(deleted.ok).toBe(true);
    expect(await isKept(browser)).toBe(false);
  });

  it("moves to whoever signed in to that browser last", async () => {
    const [first, second] = [await signup("first"), await signup("second")];
    const browser = await subscribe(first);
    await subscribe(second, browser);
    expect([await isOn(first), await isOn(second)]).toEqual([false, true]);
  });

  it("is refused with an address or keys that are not a push service's", async () => {
    const user = await signup("bad-address");
    const { subscription } = await newBrowser();
    for (const bad of [
      { ...subscription, endpoint: "http://push.example.com/plain" },
      { ...subscription, endpoint: "https://127.0.0.1/inside" },
      { ...subscription, endpoint: "https://localhost/inside" },
      { ...subscription, endpoint: 5 },
      { ...subscription, keys: { ...subscription.keys, p256dh: "AAAA" } },
      { endpoint: subscription.endpoint },
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- one at a time, to see which one is wrong
      const refused = await callJson(PUSH, { method: "PUT", token: user.token, body: bad });
      expect([refused.status, refused.body.error, bad]).toEqual([400, "invalid_push_subscription", bad]);
    }
    expect(await isOn(user)).toBe(false);
  });

  it("cannot be read or made with an API token", async () => {
    const user = await signup("api-token");
    const made = await callJson<{ token: string }>("/api/users/api-tokens/", {
      token: user.token,
      body: { label: "x" },
    });
    const { subscription } = await newBrowser();
    expect((await call(PUSH, { token: made.body.token })).status).toBe(403);
    expect((await call(PUSH, { method: "PUT", token: made.body.token, body: subscription })).status).toBe(403);
  });

  it("cannot be made on a server without push keys", async () => {
    const user = await signup("no-keys");
    const without = { ...env, VAPID_PRIVATE_KEY: "" };
    const request = (init?: RequestInit<IncomingRequestCfProperties>) =>
      worker.fetch(
        new Request<unknown, IncomingRequestCfProperties>(`${ORIGIN}${PUSH}`, {
          ...init,
          headers: { authorization: `Bearer ${user.token}`, origin: ORIGIN, "content-type": "application/json" },
        }),
        without,
        createExecutionContext()
      );
    expect(await (await request()).json()).toEqual({ publicKey: null, on: false });
    const { subscription } = await newBrowser();
    expect((await request({ method: "PUT", body: JSON.stringify(subscription) })).status).toBe(404);
  });
});
