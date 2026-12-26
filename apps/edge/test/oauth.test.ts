// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- test steps run sequentially */

// "Sign in with Incursion" for other apps (src/auth/oauth.ts), as an AI tool goes through it.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { checkRequest, findClient, isReturnAddress, registerClient, returnsTo } from "../src/auth/oauth";
import { authStub } from "../src/auth/stub";
import { pkceChallenge } from "../src/auth/tokens";
import { call, callJson, createWorkspace, ORIGIN, signup, type TTestUser } from "./helpers";

const VERIFIER = "a-verifier-that-is-long-enough-to-be-allowed-0123456789";
const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const MCP = `${ORIGIN}/api/v1/mcp`;

const cookieOf = (user: TTestUser) => `qq_session=${user.token}`;
const form = (
  path: string,
  fields: Record<string, string>,
  options: { cookie?: string; origin?: string | null } = {}
) =>
  call(path, {
    method: "POST",
    raw: new URLSearchParams(fields),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    origin: null,
    redirect: "manual",
    ...options,
  });

const register = async (redirect = CLAUDE, name = "Claude") => {
  const { status, body } = await callJson<{ client_id: string; token_endpoint_auth_method: string }>(
    "/api/oauth/register",
    {
      body: { client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: "client_secret_post" },
      origin: null,
    }
  );
  expect(status).toBe(201);
  expect(body.token_endpoint_auth_method).toBe("none");
  return body.client_id;
};

const requestOf = async (clientId: string, more: Record<string, string> = {}) => ({
  client_id: clientId,
  redirect_uri: CLAUDE,
  response_type: "code",
  state: "st&te 1",
  code_challenge: await pkceChallenge(VERIFIER),
  code_challenge_method: "S256",
  resource: MCP,
  ...more,
});

const approve = async (user: TTestUser, request: Record<string, string>, answer = "allow") => {
  const response = await form(
    "/api/oauth/authorize",
    { ...request, answer },
    { cookie: cookieOf(user), origin: ORIGIN }
  );
  expect(response.status, await response.clone().text()).toBe(303);
  return new URL(response.headers.get("location")!);
};

type TTokens = { access_token: string; refresh_token: string; expires_in: number; scope: string; error?: string };
const token = async (fields: Record<string, string>) => {
  const response = await form("/api/oauth/token", fields);
  return { status: response.status, body: (await response.json()) as TTokens };
};
const exchange = (code: string, clientId: string, more: Record<string, string> = {}) =>
  token({
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    redirect_uri: CLAUDE,
    code_verifier: VERIFIER,
    ...more,
  });
const refresh = (refreshToken: string, clientId: string) =>
  token({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId });

const connect = async (user: TTestUser, more: Record<string, string> = {}) => {
  const clientId = await register();
  const back = await approve(user, await requestOf(clientId, more));
  const { status, body } = await exchange(back.searchParams.get("code")!, clientId);
  expect(status, JSON.stringify(body)).toBe(200);
  return { clientId, tokens: body };
};

const mcp = (bearer: string | undefined, path = "/api/v1/mcp", method = "tools/list", params: object = {}) =>
  call(path, { ...(bearer ? { token: bearer } : {}), body: { jsonrpc: "2.0", id: 1, method, params }, origin: null });

describe("sign in with Incursion", () => {
  it("leads an AI tool from a refused request to the sign-in", async () => {
    const refused = await mcp(undefined);
    expect(refused.status).toBe(401);
    const header = refused.headers.get("www-authenticate")!;
    expect(header).toContain('scope="mcp"');
    expect(header).not.toContain("invalid_token");
    const resource = await callJson(new URL(/resource_metadata="([^"]+)"/.exec(header)![1]!).pathname);
    expect(resource.body).toMatchObject({ resource: MCP, authorization_servers: [ORIGIN] });
    const server = await callJson("/.well-known/oauth-authorization-server");
    expect(server.body).toMatchObject({
      issuer: ORIGIN,
      code_challenge_methods_supported: ["S256"],
      registration_endpoint: `${ORIGIN}/api/oauth/register`,
    });
    expect((await mcp("qq_wrong")).headers.get("www-authenticate")).toContain('error="invalid_token"');
    expect((await mcp(undefined, "/api/v1/mcp/readonly")).headers.get("www-authenticate")).toContain("mcp:read");
    // Names an app tries that we do not have: not the web app's page.
    expect((await call("/.well-known/openid-configuration")).status).toBe(404);
  });

  it("asks the person, then gives the app a token that works on MCP and nowhere else", async () => {
    const owner = await signup("owner");
    await createWorkspace(owner);
    const clientId = await register();
    const request = await requestOf(clientId);
    const path = `/api/oauth/authorize?${new URLSearchParams(request)}`;

    const signedOut = await call(path, { redirect: "manual" });
    expect(signedOut.status).toBe(303);
    const next = new URL(signedOut.headers.get("location")!, ORIGIN).searchParams.get("next_path")!;
    // What safeNextPath in auth/google.ts lets through.
    expect(next).toMatch(/^\/api\/oauth\/authorize\?[\w\-./?=&%#]+$/);
    expect(new URL(next, ORIGIN).searchParams.get("state")).toBe("st&te 1");

    const page = await call(`${path}&answer=allow`, { cookie: cookieOf(owner), origin: null });
    const html = await page.text();
    expect(html).toContain("Connect Claude to Incursion?");
    expect(html).toContain("claude.ai");
    expect(html).toContain(owner.email);
    // A link cannot bring its own answer.
    expect(html).not.toContain('type="hidden" name="answer"');
    expect(page.headers.get("x-frame-options")).toBe("DENY");

    const back = await approve(owner, request);
    expect(back.origin + back.pathname).toBe(CLAUDE);
    expect(back.searchParams.get("state")).toBe("st&te 1");
    expect(back.searchParams.get("iss")).toBe(ORIGIN);
    const code = back.searchParams.get("code")!;
    const { body } = await exchange(code, clientId);
    expect(body).toMatchObject({ scope: "mcp", expires_in: 3600 });

    const listed = (await (await mcp(body.access_token)).json()) as { result: { tools: { name: string }[] } };
    expect(listed.result.tools.map((t) => t.name)).toContain("create_work_item");
    expect((await call("/api/workspaces", { token: body.access_token, origin: null })).status).toBe(403);
    expect((await call("/api/auth/me", { token: body.access_token, origin: null })).status).toBe(403);
    // The code works once.
    expect((await exchange(code, clientId)).body.error).toBe("invalid_grant");

    // It is in the person's list, where deleting it disconnects the app.
    const mine = await callJson<{ id: string; label: string; expired_at: null; is_active: boolean }[]>(
      "/api/users/api-tokens/",
      { token: owner.token }
    );
    expect(mine.body).toMatchObject([{ label: "Claude", expired_at: null, is_active: true }]);
    await call(`/api/users/api-tokens/${mine.body[0]!.id}/`, { method: "DELETE", token: owner.token });
    expect((await mcp(body.access_token)).status).toBe(401);
    expect((await refresh(body.refresh_token, clientId)).body.error).toBe("invalid_grant");
  });

  it("takes only the person's own answer", async () => {
    const owner = await signup("owner");
    const request = await requestOf(await register());
    const denied = await approve(owner, request, "deny");
    expect(denied.searchParams.get("error")).toBe("access_denied");
    expect(denied.searchParams.get("code")).toBeNull();
    const cookie = cookieOf(owner);
    const elsewhere = await form(
      "/api/oauth/authorize",
      { ...request, answer: "allow" },
      { cookie, origin: "https://evil.example" }
    );
    expect(elsewhere.status).toBe(403);
    expect((await form("/api/oauth/authorize", { ...request, answer: "allow" }, { cookie })).status).toBe(403);
    // A token, unlike a person, cannot approve more access for itself.
    const { tokens } = await connect(owner);
    const path = `/api/oauth/authorize?${new URLSearchParams(request)}`;
    expect((await call(path, { token: tokens.access_token, origin: null })).status).toBe(403);
  });

  it("sends nobody to an address the app did not register, and answers no wrong request there", async () => {
    const owner = await signup("owner");
    const good = await requestOf(await register());
    for (const wrong of [
      { redirect_uri: "https://evil.example/callback" },
      { client_id: "app_nonsense" },
      { response_type: "token" },
      { code_challenge_method: "plain" },
      { resource: "https://other.example/mcp" },
    ]) {
      const query = new URLSearchParams({ ...good, ...wrong });
      const response = await call(`/api/oauth/authorize?${query}`, {
        cookie: cookieOf(owner),
        origin: null,
        redirect: "manual",
      });
      expect(response.status, JSON.stringify(wrong)).toBe(400);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  it("needs the verifier, the same app and the same address for a code", async () => {
    const owner = await signup("owner");
    const clientId = await register();
    const other = await register(CLAUDE, "Other");
    for (const [id, more] of [
      [clientId, { code_verifier: "wrong" }],
      [clientId, { redirect_uri: "https://claude.ai/other" }],
      [other, {}],
    ] as const) {
      const back = await approve(owner, await requestOf(clientId));
      const { status, body } = await exchange(back.searchParams.get("code")!, id, more);
      expect([status, body.error]).toEqual([400, "invalid_grant"]);
    }
  });

  it("renews the token, forgives a lost answer, and ends the connection when an old copy comes back", async () => {
    const owner = await signup("owner");
    const { clientId, tokens } = await connect(owner);
    const second = await refresh(tokens.refresh_token, clientId);
    expect(second.status).toBe(200);
    expect((await mcp(tokens.access_token)).status).toBe(401);
    expect((await mcp(second.body.access_token)).status).toBe(200);
    // The answer got lost: the app asks again with the token it still has.
    const third = await refresh(tokens.refresh_token, clientId);
    expect(third.status).toBe(200);
    expect((await refresh(third.body.refresh_token, "app_other")).status).toBe(400);
    // Much later, the replaced one means someone copied it.
    await runInDurableObject(authStub(env), (_i, state) => {
      state.storage.sql.exec("UPDATE api_tokens SET refreshed_at = refreshed_at - 3600");
    });
    expect((await refresh(second.body.refresh_token, clientId)).body.error).toBe("invalid_grant");
    expect((await mcp(third.body.access_token)).status).toBe(401);
  });

  it("stops an expired token, until it is renewed", async () => {
    const owner = await signup("owner");
    const { clientId, tokens } = await connect(owner);
    const age = (seconds: number) =>
      runInDurableObject(authStub(env), (_i, state) => {
        state.storage.sql.exec("UPDATE api_tokens SET expires_at = expires_at - ?", seconds);
      });
    await age(3601);
    expect((await mcp(tokens.access_token)).status).toBe(401);
    const renewed = await refresh(tokens.refresh_token, clientId);
    expect((await mcp(renewed.body.access_token)).status).toBe(200);
    await age(91 * 24 * 3600);
    expect((await refresh(renewed.body.refresh_token, clientId)).body.error).toBe("invalid_grant");
  });

  it("keeps a read-only connection to looking things up, on either address", async () => {
    const owner = await signup("owner");
    const { tokens } = await connect(owner, { resource: `${MCP}/readonly` });
    expect(tokens.scope).toBe("mcp:read");
    const { result } = (await (await mcp(tokens.access_token)).json()) as { result: { tools: { name: string }[] } };
    expect(result.tools.every((t) => /^(list|get)_/.test(t.name))).toBe(true);
  });

  it("gives an integration the API with one token until it is disconnected, only when it asks for that", async () => {
    const owner = await signup("owner");
    const workspace = await createWorkspace(owner);
    const { tokens } = await connect(owner, { scope: "api", resource: ORIGIN });
    expect(tokens).toMatchObject({ scope: "api" });
    expect(tokens.refresh_token).toBeUndefined();
    const { body } = await callJson<{ workspaces: { slug: string }[] }>("/api/workspaces", {
      token: tokens.access_token,
      origin: null,
    });
    expect(body.workspaces.map((w) => w.slug)).toEqual([workspace.slug]);
    expect((await call("/api/users/api-tokens/", { token: tokens.access_token, origin: null })).status).toBe(403);
    expect((await connect(owner, { scope: "api mcp" })).tokens.scope).toBe("mcp");
    await form("/api/oauth/revoke", { token: tokens.access_token });
    expect((await call("/api/workspaces", { token: tokens.access_token, origin: null })).status).toBe(401);
  });
});

describe("apps", () => {
  it("may be sent back to https, this computer or their own scheme", () => {
    for (const good of [
      CLAUDE,
      "http://127.0.0.1:33418/",
      "http://localhost/cb",
      "cursor://anysphere.cursor-mcp/oauth/callback",
    ])
      expect(isReturnAddress(good), good).toBe(true);
    for (const bad of [
      "http://evil.example/",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://a@b.example/",
      "https://a.example/#x",
      "nope",
      1,
    ])
      expect(isReturnAddress(bad), String(bad)).toBe(false);
    expect(returnsTo("cursor://anysphere.cursor-mcp/oauth/callback")).toBe("the cursor app on this computer");
  });

  it("on this computer may use any port, but not another path", async () => {
    const { id } = registerClient({ client_name: "Codex", redirect_uris: ["http://127.0.0.1/callback"] });
    const check = async (redirect: string) =>
      "request" in (await checkRequest(new URLSearchParams(await requestOf(id, { redirect_uri: redirect })), env));
    expect(await check("http://127.0.0.1:50123/callback")).toBe(true);
    expect(await check("http://127.0.0.1:50123/other")).toBe(false);
    expect(await check("http://localhost:50123/callback")).toBe(false);
  });

  it("can describe themselves at an https address, which must name itself", async () => {
    const id = "https://vscode.example/oauth/client-metadata.json";
    const served = (document: object, status = 200) =>
      (() => Promise.resolve(Response.json(document, { status }))) as typeof fetch;
    const document = { client_id: id, client_name: "VS\u202e Code", redirect_uris: ["http://127.0.0.1:33418/"] };
    expect(await findClient(id, served(document))).toMatchObject({ id, name: "VS Code" });
    expect(await findClient(id, served({ ...document, client_id: "https://other.example/x" }))).toBeNull();
    expect(await findClient(id, served(document, 302))).toBeNull();
    expect(await findClient(id, served({ ...document, pad: "x".repeat(20_000) }))).toBeNull();
    for (const inside of [
      "https://127.0.0.1/x",
      "http://vscode.example/x",
      "https://db.internal/x",
      "https://vscode.example/",
    ])
      expect(await findClient(inside, served({ ...document, client_id: inside })), inside).toBeNull();
  });
});
