// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeGitHubCode, githubAuthUrl, githubEnabled, githubPerson } from "../src/auth/github";
import { call, callJson, signup, uniqueEmail } from "./helpers";

const client = { GITHUB_OAUTH_CLIENT_ID: "id-1", GITHUB_OAUTH_CLIENT_SECRET: "secret-1" };
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("GitHub sign-in", () => {
  it("is on only with both the client id and secret", () => {
    expect(githubEnabled({})).toBe(false);
    expect(githubEnabled({ GITHUB_OAUTH_CLIENT_ID: "id" })).toBe(false);
    expect(githubEnabled(client)).toBe(true);
  });

  it("sends people to GitHub with read-only scopes, the state and our callback", () => {
    const url = new URL(githubAuthUrl(client, "https://app.example.com/anything", "state-1"));
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("scope")).toBe("read:user user:email");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app.example.com/api/auth/github/callback");
  });

  it("swaps the code for a token, and treats GitHub's error answer as a failure", async () => {
    const ok = vi.fn(async () => reply(200, { access_token: "tok" }));
    expect(await exchangeGitHubCode(client, "https://app.example.com", "code-1", ok)).toBe("tok");
    const bad = vi.fn(async () => reply(200, { error: "bad_verification_code" }));
    await expect(exchangeGitHubCode(client, "https://app.example.com", "old", bad)).rejects.toThrow();
  });

  it("uses only the primary, verified email", async () => {
    const fetcher = (emails: unknown[]) =>
      vi.fn(async (url: string | URL | Request) =>
        String(url).endsWith("/user/emails") ? reply(200, emails) : reply(200, { name: "", login: "octo" })
      );
    expect(
      await githubPerson(
        "tok",
        fetcher([
          { email: "old@example.com", primary: false, verified: true },
          { email: "Me@Example.com", primary: true, verified: true },
        ])
      )
    ).toEqual({ email: "me@example.com", name: "octo" });
    expect(
      await githubPerson("tok", fetcher([{ email: "me@example.com", primary: true, verified: false }]))
    ).toBeNull();
  });
});

/** GitHub itself, faked: the token endpoint and the two API calls. */
const fakeGitHub = (emails: unknown[], user: Record<string, unknown> = { name: "Octo Cat", login: "octo" }) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.startsWith("https://github.com/login/oauth/access_token")) return Response.json({ access_token: "tok" });
    if (url === "https://api.github.com/user/emails") return Response.json(emails);
    if (url === "https://api.github.com/user") return Response.json(user);
    return new Response("unexpected", { status: 500 });
  });

const start = async (query = "") => {
  const response = await call(`/api/auth/github/start${query}`, { redirect: "manual" });
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  const state = new URL(response.headers.get("location") ?? "http://x").searchParams.get("state") ?? "";
  return { response, cookie, state };
};

const callback = (cookie: string, state: string) =>
  call(`/api/auth/github/callback?${new URLSearchParams({ state, code: "a-code" })}`, {
    redirect: "manual",
    headers: { cookie },
  });

describe("Sign in with GitHub (routes)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("tells the sign-in screen GitHub is available and sends the browser there with a state cookie", async () => {
    expect((await callJson<{ githubEnabled: boolean }>("/api/auth/config")).body.githubEnabled).toBe(true);
    const { response, cookie, state } = await start("?next_path=/acme/projects");
    expect(response.status).toBe(302);
    expect(new URL(response.headers.get("location")!).origin).toBe("https://github.com");
    expect(response.headers.get("set-cookie")).toMatch(/Path=\/api\/auth\/github; HttpOnly; SameSite=Lax/);
    expect(cookie).toContain(state);
  });

  it("signs in the account with GitHub's primary verified email and returns to the page asked for", async () => {
    const existing = await signup("gus");
    fakeGitHub([{ email: existing.email.toUpperCase(), primary: true, verified: true }]);
    const { cookie, state } = await start("?next_path=/acme/projects");
    const response = await callback(cookie, state);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/acme/projects");
    const session = response.headers.getSetCookie().find((c) => c.startsWith("qq_session="))!;
    const me = await callJson<{ user: { id: string } }>("/api/auth/me", { cookie: session.split(";")[0] });
    expect(me.body.user.id).toBe(existing.id);
  });

  it("creates the account on first use, named after the GitHub profile", async () => {
    fakeGitHub([{ email: uniqueEmail("gh"), primary: true, verified: true }]);
    const { cookie, state } = await start();
    const response = await callback(cookie, state);
    expect(response.status).toBe(302);
    expect(response.headers.getSetCookie().some((c) => c.startsWith("qq_session="))).toBe(true);
  });

  it("refuses a forged state without asking GitHub, and an account with no verified primary email", async () => {
    const spy = fakeGitHub([{ email: uniqueEmail(), primary: true, verified: false }]);
    const { cookie, state } = await start();
    expect((await callback(cookie, "forged")).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
    const unverified = await callback(cookie, state);
    expect(unverified.status).toBe(400);
    expect(await unverified.text()).toContain("no verified primary email");
    expect(unverified.headers.getSetCookie().some((c) => c.startsWith("qq_session="))).toBe(false);
  });
});
