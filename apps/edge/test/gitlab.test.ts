// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeGitLabCode, gitlabAuthUrl, gitlabEnabled, gitlabPerson } from "../src/auth/gitlab";
import { call, callJson, signup, uniqueEmail } from "./helpers";

const client = { GITLAB_OAUTH_CLIENT_ID: "id-1", GITLAB_OAUTH_CLIENT_SECRET: "secret-1" };
const reply = (status: number, body: unknown) => Response.json(body, { status });

describe("GitLab sign-in", () => {
  it("is on only with both the client id and secret", () => {
    expect(gitlabEnabled({ GITLAB_OAUTH_CLIENT_ID: "id" })).toBe(false);
    expect(gitlabEnabled(client)).toBe(true);
  });

  it("sends people to GitLab with the read_user scope, the state and our callback", () => {
    const url = new URL(gitlabAuthUrl(client, "https://app.example.com/anything", "state-1"));
    expect(url.origin + url.pathname).toBe("https://gitlab.com/oauth/authorize");
    expect(url.searchParams.get("scope")).toBe("read_user");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app.example.com/api/auth/gitlab/callback");
  });

  it("swaps the code for a token, and fails without one", async () => {
    expect(
      await exchangeGitLabCode(
        client,
        "https://a.example",
        "c",
        vi.fn(async () => reply(200, { access_token: "tok" }))
      )
    ).toBe("tok");
    await expect(
      exchangeGitLabCode(
        client,
        "https://a.example",
        "c",
        vi.fn(async () => reply(400, {}))
      )
    ).rejects.toThrow();
  });

  it("uses the email only once GitLab has confirmed it", async () => {
    const user = (body: unknown) => vi.fn(async () => reply(200, body));
    expect(
      await gitlabPerson("tok", user({ email: "Me@Example.com", confirmed_at: "2026-01-01", name: "", username: "me" }))
    ).toEqual({
      email: "me@example.com",
      name: "me",
    });
    expect(await gitlabPerson("tok", user({ email: "me@example.com", confirmed_at: null }))).toBeNull();
  });
});

const fakeGitLab = (user: Record<string, unknown>) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "https://gitlab.com/oauth/token") return Response.json({ access_token: "tok" });
    if (url === "https://gitlab.com/api/v4/user") return Response.json(user);
    return new Response("unexpected", { status: 500 });
  });

const start = async () => {
  const response = await call("/api/auth/gitlab/start?next_path=/acme/projects", { redirect: "manual" });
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

  it("is offered on the sign-in screen and signs in the account with the confirmed email", async () => {
    expect((await callJson<{ gitlabEnabled: boolean }>("/api/auth/config")).body.gitlabEnabled).toBe(true);
    const existing = await signup("gil");
    fakeGitLab({ email: existing.email, confirmed_at: "2026-01-01", name: "Gil" });
    const { response, cookie, state } = await start();
    expect(new URL(response.headers.get("location")!).origin).toBe("https://gitlab.com");
    const done = await callback(cookie, state);
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toBe("/acme/projects");
    const session = done.headers.getSetCookie().find((c) => c.startsWith("qq_session="))!;
    const me = await callJson<{ user: { id: string } }>("/api/auth/me", { cookie: session.split(";")[0] });
    expect(me.body.user.id).toBe(existing.id);
  });

  it("refuses a forged state and an unconfirmed email", async () => {
    const spy = fakeGitLab({ email: uniqueEmail(), confirmed_at: null });
    const { cookie, state } = await start();
    expect((await callback(cookie, "forged")).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
    const unconfirmed = await callback(cookie, state);
    expect(unconfirmed.status).toBe(400);
    expect(unconfirmed.headers.getSetCookie().some((c) => c.startsWith("qq_session="))).toBe(false);
  });
});
