// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Enterprise: single sign-on with OpenID Connect (auth/oidc.ts, index.ts /sso), enforced SSO, and
// SCIM 2.0 provisioning (index.ts /api/scim/v2).

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { authorizeUrl, discover, exchangeCode, idTokenPerson, pkceChallenge } from "../src/auth/oidc";
import { call, callJson, createWorkspace, signup } from "./helpers";

const ISSUER = "https://idp.acme.test";
const token = (claims: Record<string, unknown>) =>
  `x.${btoa(JSON.stringify(claims)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}.y`;
const now = 1_800_000_000;
const good = {
  iss: ISSUER,
  aud: "client-1",
  exp: now + 300,
  nonce: "n1",
  email: "Pat@Acme.test",
  email_verified: true,
};
const expected = { issuer: ISSUER, clientId: "client-1", nonce: "n1", nowSeconds: now };
/** A fetch that always answers with this JSON. */
const answer = (doc: Record<string, unknown>) => (async () => Response.json(doc)) as unknown as typeof fetch;

describe("OpenID Connect", () => {
  it("accepts an ID token only for the right issuer, audience, expiry and nonce", () => {
    expect(idTokenPerson(token(good), expected)).toEqual({ email: "pat@acme.test", name: "" });
    expect(idTokenPerson(token({ ...good, iss: "https://evil.test" }), expected)).toEqual({ error: "wrong_issuer" });
    expect(idTokenPerson(token({ ...good, aud: ["other"] }), expected)).toEqual({ error: "wrong_audience" });
    expect(idTokenPerson(token({ ...good, exp: now - 1 }), expected)).toEqual({ error: "expired" });
    expect(idTokenPerson(token({ ...good, nonce: "replayed" }), expected)).toEqual({ error: "wrong_nonce" });
    expect(idTokenPerson(token({ ...good, email_verified: false }), expected)).toEqual({ error: "email_not_verified" });
    expect(idTokenPerson(undefined, expected)).toEqual({ error: "no_id_token" });
    // Microsoft Entra ID: no email claim, the address in preferred_username, the audience in a list.
    const entra = { iss: ISSUER, aud: ["client-1"], exp: now + 300, nonce: "n1", preferred_username: "kim@acme.test" };
    expect(idTokenPerson(token(entra), expected)).toEqual({ email: "kim@acme.test", name: "" });
  });

  it("trusts a discovery document only when it names the same issuer and uses https", async () => {
    const doc = { issuer: `${ISSUER}/`, authorization_endpoint: `${ISSUER}/auth`, token_endpoint: `${ISSUER}/token` };
    expect(await discover(ISSUER, answer(doc))).toEqual({ ...doc, issuer: ISSUER });
    await expect(discover(ISSUER, answer({ ...doc, issuer: "https://evil.test" }))).rejects.toThrow("issuer_mismatch");
    await expect(discover(ISSUER, answer({ ...doc, token_endpoint: "http://idp.acme.test/token" }))).rejects.toThrow(
      "bad_endpoints"
    );
  });

  it("asks with PKCE and swaps the code with the client secret", async () => {
    const provider = { issuer: ISSUER, authorization_endpoint: `${ISSUER}/auth`, token_endpoint: `${ISSUER}/token` };
    const url = new URL(
      authorizeUrl(provider, {
        clientId: "client-1",
        redirectUri: "https://app.test/api/auth/sso/callback",
        state: "s",
        nonce: "n",
        challenge: await pkceChallenge("verifier"),
        loginHint: "pat@acme.test",
      })
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    let sent: { headers: Headers; body: string } | undefined;
    const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent = { headers: new Headers(init?.headers), body: String(init?.body) };
      return Response.json({ id_token: "t" });
    }) as typeof fetch;
    await exchangeCode(
      provider,
      { clientId: "client-1", clientSecret: "s3cret", code: "c", redirectUri: "https://app.test/cb", verifier: "v" },
      fetcher
    );
    expect(sent?.headers.get("authorization")).toBe(`Basic ${btoa("client-1:s3cret")}`);
    expect(new URLSearchParams(sent?.body).get("code_verifier")).toBe("v");
  });
});

/** A workspace with a domain it proved; its admin is the owner. */
const company = async () => {
  const owner = await signup("ssoowner");
  const workspace = await createWorkspace(owner);
  const domain = `acme-${crypto.randomUUID().slice(0, 8)}.test`;
  const auth = authStub(env);
  await auth.setWorkspaceDomains(workspace.id, [domain], `owner@${domain}`);
  await auth.proveDomain(workspace.id, domain);
  return { owner, workspace, domain };
};

describe("single sign-on settings and enforcement", () => {
  it("lets admins set SSO up, keeps the secret out of answers, and refuses bad settings", async () => {
    const { owner, workspace } = await company();
    const path = `/api/workspaces/${workspace.slug}/sso`;
    const put = (body: Record<string, unknown>) => callJson(path, { method: "PUT", token: owner.token, body });
    expect((await put({ issuer: "http://idp.test", client_id: "c", client_secret: "s" })).body).toMatchObject({
      error: "invalid_issuer",
    });
    expect((await put({ issuer: ISSUER, client_id: "c" })).body).toMatchObject({ error: "client_secret_required" });
    const saved = await call(path, {
      method: "PUT",
      token: owner.token,
      body: { issuer: ISSUER, client_id: "client-1", client_secret: "s3cret" },
    });
    expect(saved.status).toBe(204);
    const read = await callJson<Record<string, unknown>>(path, { token: owner.token });
    expect(read.body).toMatchObject({ configured: true, issuer: ISSUER, client_id: "client-1", enforced: false });
    expect(JSON.stringify(read.body)).not.toContain("s3cret");
    expect(await authStub(env).ssoClientSecret(workspace.id)).toBe("s3cret");
    const outsider = await signup("ssooutsider");
    expect((await call(path, { token: outsider.token })).status).toBe(403);
  });

  it("enforced SSO refuses passwords for the company's domain, except for the workspace owner", async () => {
    const { owner, workspace, domain } = await company();
    await call(`/api/workspaces/${workspace.slug}/sso`, {
      method: "PUT",
      token: owner.token,
      body: { issuer: ISSUER, client_id: "client-1", client_secret: "s3cret", enforced: true },
    });
    const email = `kim@${domain}`;
    await callJson("/api/auth/signup", { body: { email, password: "a-strong-password", displayName: "Kim" } });
    const login = await callJson("/api/auth/login", { body: { email, password: "a-strong-password" } });
    expect(login).toMatchObject({ status: 403, body: { error: "sso_required" } });
    expect((await callJson("/api/auth/magic-link", { body: { email } })).body).toMatchObject({ error: "sso_required" });
    // The owner signed up with another address, but even at the domain they would be exempt.
    expect(
      (await callJson("/api/auth/login", { body: { email: owner.email, password: "a-strong-password" } })).status
    ).toBe(200);

    // Starting SSO finds the workspace by domain; an unknown domain has none.
    expect((await call("/api/auth/sso/start", { body: { email: "x@nowhere.test" } })).status).toBe(404);
    // The provider is not reachable from tests: a clear error, no half-made sign-in.
    expect((await callJson("/api/auth/sso/start", { body: { email } })).body).toMatchObject({
      error: "sso_provider_unreachable",
    });
  });

  it("signs in someone the provider vouched for only at a domain it proved, as an SSO session", async () => {
    const { workspace, domain } = await company();
    await call(`/api/workspaces/${workspace.slug}/sso`, {
      method: "PUT",
      token: (await signup("x")).token,
      body: { issuer: ISSUER, client_id: "c", client_secret: "s" },
    });
    const ok = await authStub(env).signInWithSso({ workspaceId: workspace.id, email: `lee@${domain}`, name: "Lee" });
    expect(ok.ok && ok.value.session.method).toBe("sso");
    const other = await authStub(env).signInWithSso({
      workspaceId: workspace.id,
      email: "lee@elsewhere.test",
      name: "",
    });
    expect(other).toMatchObject({ ok: false, code: "domain_not_proved" });

    // Approving a domain is open to any admin with an address there, so it is not enough on its own.
    const rival = await createWorkspace(await signup("rival"));
    await authStub(env).setWorkspaceDomains(rival.id, [domain], `rival@${domain}`);
    const taken = await authStub(env).signInWithSso({ workspaceId: rival.id, email: `lee@${domain}`, name: "" });
    expect(taken).toMatchObject({ ok: false, code: "domain_not_proved" });
  });
});

describe("SCIM provisioning", () => {
  it("lets a directory add, find, deactivate and remove people with the workspace's token", async () => {
    const { owner, workspace, domain } = await company();
    const made = await callJson<{ url: string; token: string }>(`/api/workspaces/${workspace.slug}/scim`, {
      method: "POST",
      token: owner.token,
    });
    const base = new URL(made.body.url).pathname;
    const scim = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
      callJson<Record<string, unknown>>(`${base}${path}`, {
        origin: null,
        ...(init.method ? { method: init.method } : {}),
        ...(init.body ? { body: init.body } : {}),
        headers: { authorization: `Bearer ${init.token ?? made.body.token}` },
      });

    expect((await scim("/Users", { token: "wrong" })).status).toBe(401);
    expect((await scim("/ServiceProviderConfig")).body).toMatchObject({ patch: { supported: true } });

    const created = await scim("/Users", {
      method: "POST",
      body: { userName: `sam@${domain}`, name: { givenName: "Sam", familyName: "Ray" }, active: true },
    });
    expect(created.status).toBe(201);
    const id = String(created.body.id);
    expect(created.body).toMatchObject({ userName: `sam@${domain}`, active: true });
    expect((await scim("/Users", { method: "POST", body: { userName: `sam@${domain}` } })).status).toBe(409);
    expect((await scim("/Users", { method: "POST", body: { userName: "sam@elsewhere.test" } })).status).toBe(403);

    const found = await scim(`/Users?filter=${encodeURIComponent(`userName eq "sam@${domain}"`)}`);
    expect(found.body).toMatchObject({ totalResults: 1 });

    const deactivated = await scim(`/Users/${id}`, {
      method: "PATCH",
      body: { Operations: [{ op: "replace", path: "active", value: false }] },
    });
    expect(deactivated.body).toMatchObject({ active: false });
    expect((await scim(`/Users?filter=${encodeURIComponent(`userName eq "sam@${domain}"`)}`)).body).toMatchObject({
      totalResults: 0,
    });
    expect((await scim(`/Users/${id}`)).body).toMatchObject({ active: false });

    // The workspace's last admin cannot be deactivated by the directory.
    expect(
      (
        await scim(`/Users/${owner.id}`, {
          method: "PATCH",
          body: { Operations: [{ op: "replace", value: { active: false } }] },
        })
      ).status
    ).toBe(409);

    // Turning SCIM off stops the token.
    await call(`/api/workspaces/${workspace.slug}/scim`, { method: "DELETE", token: owner.token });
    expect((await scim("/Users")).status).toBe(401);

    // Each change to how people join, and what the directory did, is in the audit log.
    const log = await callJson<{ events: { actor: string; action: string; detail: string }[] }>(
      `/api/workspaces/${workspace.slug}/security-events`,
      { token: owner.token }
    );
    expect(log.body.events.map((event) => event.action)).toEqual([
      "Turned SCIM off",
      "Deactivated a person and ended their sessions",
      "Added a person",
      "Made a new SCIM token",
    ]);
    expect(log.body.events[1]).toMatchObject({ actor: "Directory (SCIM)", detail: `sam@${domain}` });
  });
});
