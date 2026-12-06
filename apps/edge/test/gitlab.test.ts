// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeGitLabCode, gitlabAuthUrl, gitlabEnabled, gitlabPerson } from "../src/auth/gitlab";
import { call, callJson, signup, uniqueEmail } from "./helpers";

const client = { GITLAB_OAUTH_CLIENT_ID: "id-1", GITLAB_OAUTH_CLIENT_SECRET: "secret-1" };
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("GitLab sign-in", () => {
  it("is on only with both the client id and secret", () => {
    expect(gitlabEnabled({})).toBe(false);
    expect(gitlabEnabled({ GITLAB_OAUTH_CLIENT_ID: "id" })).toBe(false);
    expect(gitlabEnabled(client)).toBe(true);
  });

  it("sends people to GitLab with read-only OpenID scopes, the state and our callback", () => {
    const url = new URL(gitlabAuthUrl(client, "https://app.example.com/anything", "state-1"));
    expect(url.origin + url.pathname).toBe("https://gitlab.com/oauth/authorize");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app.example.com/api/auth/gitlab/callback");
  });

  it("swaps the code for a token, and treats an error answer as a failure", async () => {
    const ok = vi.fn(async () => reply(200, { access_token: "tok" }));
    expect(await exchangeGitLabCode(client, "https://app.example.com", "code-1", ok)).toBe("tok");
    const bad = vi.fn(async () => reply(400, { error: "invalid_grant" }));
    await expect(exchangeGitLabCode(client, "https://app.example.com", "old", bad)).rejects.toThrow();
  });

  it("uses the email only when GitLab says it is verified", async () => {
    const info = (body: unknown) => vi.fn(async () => reply(200, body));
    expect(
      await gitlabPerson("tok", info({ email: "Me@Example.com", email_verified: true, name: "", nickname: "me" }))
    ).toEqual({ email: "me@example.com", name: "me" });
    expect(await gitlabPerson("tok", info({ email: "me@example.com", email_verified: false }))).toBeNull();
  });
});

/** GitLab itself, faked: the token endpoint and userinfo. */
const fakeGitLab = (info: Record<string, unknown>) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "https://gitlab.com/oauth/token") return Response.json({ access_token: "tok" });
    if (url === "https://gitlab.com/oauth/userinfo") return Response.json(info);
    return new Response("unexpected", { status: 500 });
  });

const start = async (query = "") => {
  const response = await call(`/api/auth/gitlab/start${query}`, { redirect: "manual" });
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  const state = new URL(response.headers.get("location") ?? "http://x").searchParams.get("state") ?? "";
  return { response, cookie, state };
};

const callback = (cookie: string, state: string) =>
  call(`/api/auth/gitlab/callback?${new URLSearchParams({ state, code: "a-code" })}`, {
    redirect: "manual",
    headers: { cookie },
  });

describe("Sign in with GitLab (routes)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("tells the sign-in screen GitLab is available and sends the browser there with a state cookie", async () => {
    expect((await callJson<{ gitlabEnabled: boolean }>("/api/auth/config")).body.gitlabEnabled).toBe(true);
    const { response, cookie, state } = await start("?next_path=/acme/projects");
    expect(response.status).toBe(302);
    expect(new URL(response.headers.get("location")!).origin).toBe("https://gitlab.com");
    expect(response.headers.get("set-cookie")).toMatch(/Path=\/api\/auth\/gitlab; HttpOnly; SameSite=Lax/);
    expect(cookie).toContain(state);
  });

  it("signs in the account with GitLab's verified email and returns to the page asked for", async () => {
    const existing = await signup("gil");
    fakeGitLab({ email: existing.email.toUpperCase(), email_verified: true, name: "Gil" });
    const { cookie, state } = await start("?next_path=/acme/projects");
    const response = await callback(cookie, state);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/acme/projects");
    const session = response.headers.getSetCookie().find((c) => c.startsWith("qq_session="))!;
    const me = await callJson<{ user: { id: string } }>("/api/auth/me", { cookie: session.split(";")[0] });
    expect(me.body.user.id).toBe(existing.id);
  });

  it("creates the account on first use", async () => {
    fakeGitLab({ email: uniqueEmail("gl"), email_verified: true, name: "New Person" });
    const { cookie, state } = await start();
    const response = await callback(cookie, state);
    expect(response.status).toBe(302);
    expect(response.headers.getSetCookie().some((c) => c.startsWith("qq_session="))).toBe(true);
  });

  it("refuses a forged state without asking GitLab, and an unverified email", async () => {
    const spy = fakeGitLab({ email: uniqueEmail(), email_verified: false });
    const { cookie, state } = await start();
    expect((await callback(cookie, "forged")).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
    const unverified = await callback(cookie, state);
    expect(unverified.status).toBe(400);
    expect(await unverified.text()).toContain("no verified email");
    expect(unverified.headers.getSetCookie().some((c) => c.startsWith("qq_session="))).toBe(false);
  });
});
