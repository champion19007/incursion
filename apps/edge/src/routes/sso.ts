// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Single sign-on (OpenID Connect)

import {
  authorizeUrl,
  discover,
  exchangeCode as exchangeOidcCode,
  idTokenPerson as oidcPerson,
  randomToken as oidcRandom,
  pkceChallenge,
  SSO_COOKIE,
  SSO_COOKIE_SECONDS,
} from "../auth/oidc";
import { messagePage } from "../auth/page";
import { authStub, workspaceStub } from "../auth/stub";
import { signSessionToken } from "../auth/tokens";
import type { Env } from "../env";
import { getCookie, HttpError, json, normaliseEmail, readJson, sessionCookie } from "../http";
import { hasPro } from "../pro";
import { seal, unseal } from "../seal";
import { afterSignIn, requireProAdmin, requireWorkspaceAdmin, unwrap } from "./caller";
import { route } from "./router";

const SSO = "/api/workspaces/:slug/sso";

route("GET", SSO, async (request, env, params) => {
  const { workspace } = await requireProAdmin(request, env, params.slug!, "sso");
  const origin = new URL(env.APP_ORIGIN).origin;
  return json({
    ...(await authStub(env).ssoConnection(workspace.id)),
    redirect_uri: `${origin}/api/auth/sso/callback`,
  });
});

route("PUT", SSO, async (request, env, params) => {
  const { user, workspace, stub } = await requireProAdmin(request, env, params.slug!, "sso");
  const input = await readJson<Record<string, unknown>>(request);
  unwrap(await authStub(env).setSsoConnection(workspace.id, user.id, input));
  const secret = typeof input.client_secret === "string" && input.client_secret.trim() ? ", new client secret" : "";
  const required = input.enforced === true ? "required" : "optional";
  await stub.recordSecurityEvent(user.id, "Saved single sign-on", `${String(input.issuer)}, ${required}${secret}`);
  return new Response(null, { status: 204 });
});

route("DELETE", SSO, async (request, env, params) => {
  const { user, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  await authStub(env).deleteSsoConnection(workspace.id);
  await stub.recordSecurityEvent(user.id, "Turned single sign-on off");
  return new Response(null, { status: 204 });
});

const ssoCookie = (env: Env, value: string, maxAge: number) =>
  `${SSO_COOKIE}=${encodeURIComponent(value)}; Path=/api/auth/sso; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${env.APP_ORIGIN.startsWith("https://") ? "; Secure" : ""}`;

const ssoProblem = (env: Env, message: string, status = 400) =>
  messagePage("Couldn't sign you in", message, status, { "set-cookie": ssoCookie(env, "", 0) });

/** Starts SSO for an address: its workspace's provider, a sealed state cookie, and where to go. */
route("POST", "/api/auth/sso/start", async (request, env) => {
  const { email } = await readJson<{ email?: unknown }>(request);
  const address = normaliseEmail(email);
  const connection = await authStub(env).ssoForEmail(address);
  if (!connection || !(await hasPro(env, connection.workspaceId, "sso")))
    throw new HttpError(404, "sso_not_configured");
  let provider: Awaited<ReturnType<typeof discover>>;
  try {
    provider = await discover(connection.issuer);
  } catch {
    throw new HttpError(502, "sso_provider_unreachable");
  }
  const state = oidcRandom();
  const nonce = oidcRandom();
  const verifier = oidcRandom(48);
  const flow = JSON.stringify({ state, nonce, verifier, workspaceId: connection.workspaceId });
  const sealed = await seal(env, "sso-flow:v1", "sso", flow);
  const origin = new URL(env.APP_ORIGIN).origin;
  const url = authorizeUrl(provider, {
    clientId: connection.clientId,
    redirectUri: `${origin}/api/auth/sso/callback`,
    state,
    nonce,
    challenge: await pkceChallenge(verifier),
    loginHint: address,
  });
  return json({ url }, { headers: { "set-cookie": ssoCookie(env, sealed, SSO_COOKIE_SECONDS) } });
});

/** The provider's answer: check everything, sign the person in, put them in the workspace. */
route("GET", "/api/auth/sso/callback", async (request, env, _params, url) => {
  let flow: { state: string; nonce: string; verifier: string; workspaceId: string };
  try {
    const cookie = getCookie(request, SSO_COOKIE);
    if (!cookie) throw new Error("no cookie");
    flow = JSON.parse(await unseal(env, "sso-flow:v1", "sso", cookie)) as typeof flow;
  } catch {
    return ssoProblem(env, "This sign-in expired or was started in another browser. Please start again.");
  }
  if (url.searchParams.get("state") !== flow.state) {
    return ssoProblem(env, "This sign-in expired or was started in another browser. Please start again.");
  }
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code)
    return ssoProblem(env, "The sign-in was cancelled at your company's login page.");
  const connection = await authStub(env).ssoConnection(flow.workspaceId);
  const secret =
    (await hasPro(env, flow.workspaceId, "sso")) && (await authStub(env).ssoClientSecret(flow.workspaceId));
  if (!connection.configured || !secret)
    return ssoProblem(env, "Single sign-on is no longer set up for this workspace.");
  const origin = new URL(env.APP_ORIGIN).origin;
  let person: ReturnType<typeof oidcPerson>;
  try {
    const provider = await discover(connection.issuer);
    const tokens = await exchangeOidcCode(provider, {
      clientId: connection.client_id,
      clientSecret: secret,
      code,
      redirectUri: `${origin}/api/auth/sso/callback`,
      verifier: flow.verifier,
    });
    person = oidcPerson(tokens.id_token, {
      issuer: connection.issuer,
      clientId: connection.client_id,
      nonce: flow.nonce,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
  } catch {
    return ssoProblem(env, "Your company's login could not confirm the sign-in. Please try again.", 502);
  }
  if ("error" in person)
    return ssoProblem(env, `Your company's login answered in a way we cannot accept (${person.error}).`);
  const result = await authStub(env).signInWithSso({ workspaceId: flow.workspaceId, ...person });
  if (!result.ok) return ssoProblem(env, "Your address is not at a domain this workspace has proved it owns.", 403);
  const { user, session } = result.value;
  await afterSignIn(request, env, user, session);
  const joined = await workspaceStub(env, flow.workspaceId).joinByDomain({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
  });
  if (!joined.ok && joined.code !== "already_a_member") console.error("sso join failed", joined.code);
  const slug = (await authStub(env).listWorkspaces(user.id)).find((w) => w.id === flow.workspaceId)?.slug ?? "";
  const token = await signSessionToken({ sid: session.id, uid: user.id, exp: session.expiresAt }, env);
  const headers = new Headers({ location: `${origin}/${slug}` });
  headers.append("set-cookie", sessionCookie(env.APP_ORIGIN, token, session.expiresAt - Math.floor(Date.now() / 1000)));
  headers.append("set-cookie", ssoCookie(env, "", 0));
  return new Response(null, { status: 302, headers });
});
