// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { afterEach, describe, expect, it, vi } from "vitest";
import { call, callJson, signup, type TTestUser } from "./helpers";

type TAccounts = Record<"github" | "gitlab", { available: boolean; repositories: string[] | null }>;

const start = async (provider: string, headers: Record<string, string>) => {
  const response = await call(`/api/auth/${provider}/start?purpose=repositories`, { redirect: "manual", headers });
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  const address = new URL(response.headers.get("location") ?? "http://x");
  return { response, cookie, address, state: address.searchParams.get("state") ?? "" };
};
const as = (user: TTestUser) => ({ authorization: `Bearer ${user.token}` });
const back = (provider: string, query: Record<string, string>, headers: Record<string, string>) =>
  call(`/api/auth/${provider}/callback?${new URLSearchParams(query)}`, { redirect: "manual", headers });
const listed = async (user: TTestUser) =>
  (await callJson<TAccounts>("/api/users/me/repositories", { token: user.token })).body;

/** GitHub and GitLab, faked: `names` is what the account can see, `failing` breaks the listing. */
const fake = (names: string[], failing = false) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/token") && !url.pathname.startsWith("/applications"))
      return Response.json({ access_token: "secret-access" });
    if (url.pathname.endsWith("/access_token")) return Response.json({ access_token: "secret-access" });
    if (url.pathname === "/user/repos" || url.pathname === "/api/v4/projects") {
      if (failing) return new Response("no", { status: 500 });
      const from = (Number(url.searchParams.get("page")) - 1) * 100;
      return Response.json(
        names.slice(from, from + 100).map((name) => ({ full_name: name, path_with_namespace: name }))
      );
    }
    return new Response(null, { status: 204 });
  });

describe("choosing from your own repositories", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is for signed-in people, and asks for more access than signing in does", async () => {
    expect((await start("github", {})).response.status).toBe(401);
    const user = await signup("repos");
    expect((await start("github", as(user))).address.searchParams.get("scope")).toBe("repo");
    expect((await start("gitlab", as(user))).address.searchParams.get("scope")).toBe("read_api");
    expect(await listed(user)).toEqual({
      github: { available: true, repositories: null },
      gitlab: { available: true, repositories: null },
    });
  });

  it.each([
    ["github", "https://api.github.com/applications/test-github-client/token"],
    ["gitlab", "https://gitlab.com/oauth/revoke"],
  ])("lists every page from %s, then gives the access back and keeps only the names", async (provider, revoke) => {
    const names = Array.from({ length: 130 }, (_, index) => `acme/repo-${index}`);
    const user = await signup("repos");
    const other = await signup("other");
    const { cookie, state } = await start(provider, as(user));
    const spy = fake([...names, "bad name/<script>"]);
    const response = await back(provider, { state, code: "a-code" }, { cookie, ...as(user) });
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).not.toContain("secret-access");
    expect(page).toContain('BroadcastChannel("repositories")');
    expect(spy.mock.calls.map(([address]) => String(address))).toContain(revoke);
    expect((await listed(user))[provider as "github"].repositories).toEqual(names);
    expect((await listed(other))[provider as "github"].repositories).toBeNull();
    // Kept beside the AI keys, but never shown as one.
    const keys = await callJson<{ id: string; hint: string | null }[]>("/api/users/me/ai-keys", { token: user.token });
    expect(keys.body.filter(({ hint }) => hint !== null)).toEqual([]);

    await call(`/api/users/me/repositories/${provider}`, { method: "DELETE", headers: as(user) });
    expect((await listed(user))[provider as "github"].repositories).toBeNull();
  });

  it("gives the access back when listing fails, and keeps nothing", async () => {
    const user = await signup("repos");
    const { cookie, state } = await start("github", as(user));
    const spy = fake([], true);
    expect((await back("github", { state, code: "a-code" }, { cookie, ...as(user) })).status).toBe(502);
    expect(spy.mock.calls.some(([address]) => String(address).includes("/applications/"))).toBe(true);
    expect((await listed(user)).github.repositories).toBeNull();
  });

  it("never signs anyone in, and refuses a forged state, a refusal and a signed-out return", async () => {
    const user = await signup("repos");
    const { cookie, state } = await start("github", as(user));
    const spy = fake(["acme/one"]);
    expect((await back("github", { state: "forged", code: "a-code" }, { cookie, ...as(user) })).status).toBe(400);
    expect((await back("github", { state, error: "access_denied" }, { cookie, ...as(user) })).status).toBe(400);
    const signedOut = await back("github", { state, code: "a-code" }, { cookie });
    expect(signedOut.status).toBe(401);
    expect(signedOut.headers.getSetCookie().some((one) => one.startsWith("qq_session="))).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });
});
