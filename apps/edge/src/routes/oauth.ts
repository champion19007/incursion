// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { answerUrl, checkRequest, registerClient, REQUEST_FIELDS, returnsTo, SCOPES } from "../auth/oauth";
import { approvalPage, messagePage } from "../auth/page";
import { authStub } from "../auth/stub";
import { HttpError, json, readBody, readJson } from "../http";
import { authenticateSession, unwrap } from "./caller";
import { route } from "./router";

// Sign in with Incursion, for other apps (auth/oauth.ts)

const readForm = async (request: Request) =>
  new URLSearchParams(new TextDecoder().decode(await readBody(request, 32 * 1024)));

route("POST", "/api/oauth/register", async (request) => {
  const client = registerClient(await readJson<Record<string, unknown>>(request, 32 * 1024));
  return json(
    {
      client_id: client.id,
      client_name: client.name,
      redirect_uris: client.redirects,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    { status: 201 }
  );
});

route("GET", "/api/oauth/authorize", async (request, env, _params, url) => {
  const caller = await authenticateSession(request, env).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 401) return null;
    throw error;
  });
  if (!caller) {
    // Characters safeNextPath takes, so the way back survives signing in with Google too.
    const next = `${url.pathname}?${url.searchParams.toString().replaceAll("+", "%20").replaceAll("*", "%2A")}`;
    return new Response(null, { status: 303, headers: { location: `/?next_path=${encodeURIComponent(next)}` } });
  }
  const checked = await checkRequest(url.searchParams, env);
  if ("refused" in checked) return messagePage("This app could not be connected", checked.refused, 400);
  const { client, redirectUri, scope } = checked.request;
  return approvalPage({
    app: client.name,
    returnsTo: returnsTo(redirectUri),
    email: caller.user.email,
    can: SCOPES[scope],
    fields: REQUEST_FIELDS.flatMap((name) => {
      const value = url.searchParams.get(name);
      return value === null ? [] : [[name, value] as [string, string]];
    }),
  });
});

// The person's answer. Only from the page above: assertSameOrigin refuses a form on another site.
route("POST", "/api/oauth/authorize", async (request, env) => {
  const { user, session } = await authenticateSession(request, env);
  const form = await readForm(request);
  const checked = await checkRequest(form, env);
  if ("refused" in checked) return messagePage("This app could not be connected", checked.refused, 400);
  const { redirectUri, state } = checked.request;
  const answer: Record<string, string> =
    form.get("answer") === "allow"
      ? { code: unwrap(await authStub(env).createOauthCode(user.id, session.id, checked.request)) }
      : { error: "access_denied" };
  return new Response(null, { status: 303, headers: { location: answerUrl(env, redirectUri, state, answer) } });
});

route("POST", "/api/oauth/token", async (request, env) => {
  const form = await readForm(request);
  const need = (name: string) => {
    const value = form.get(name);
    if (!value) throw new HttpError(400, "invalid_request", `${name} is required`);
    return value;
  };
  const grant = need("grant_type");
  if (grant !== "authorization_code" && grant !== "refresh_token") throw new HttpError(400, "unsupported_grant_type");
  const clientId = need("client_id");
  const tokens = unwrap(
    grant === "authorization_code"
      ? await authStub(env).exchangeOauthCode({
          code: need("code"),
          clientId,
          redirectUri: form.get("redirect_uri"),
          verifier: need("code_verifier"),
        })
      : await authStub(env).refreshOauthTokens({ refreshToken: need("refresh_token"), clientId })
  );
  return json({
    access_token: tokens.accessToken,
    token_type: "Bearer",
    scope: tokens.scope,
    ...(tokens.refreshToken ? { expires_in: tokens.expiresIn, refresh_token: tokens.refreshToken } : {}),
  });
});

route("POST", "/api/oauth/revoke", async (request, env) => {
  await authStub(env).revokeOauthToken((await readForm(request)).get("token") ?? "");
  return new Response(null, { status: 200 });
});
