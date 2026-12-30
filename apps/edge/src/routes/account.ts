// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { EMAIL_KINDS, type TApiToken, type TEmailPreferences } from "../auth/auth-do";
import { authStub } from "../auth/stub";
import { HttpError, json, readJson, sessionCookie } from "../http";
import { authenticate, authenticateSession, sessionCache, unwrap } from "./caller";
import { route } from "./router";
import { givenCode } from "./sign-in";

// Sessions (Profile > Security)

route("GET", "/api/auth/sessions", async (request, env) => {
  const { user, session } = await authenticateSession(request, env);
  return json({ sessions: await authStub(env).listSessions(user.id, session.id) });
});

route("POST", "/api/auth/sessions/revoke-others", async (request, env) => {
  const { user, session } = await authenticateSession(request, env);
  await authStub(env).revokeOtherSessions(user.id, session.id);
  return new Response(null, { status: 204 });
});

route("DELETE", "/api/auth/sessions/:sessionId", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  unwrap(await authStub(env).revokeSession(user.id, params.sessionId ?? ""));
  return new Response(null, { status: 204 });
});

route("GET", "/api/auth/me", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ user });
});

route("POST", "/api/auth/password", async (request, env) => {
  const { session } = await authenticateSession(request, env);
  const body = await readJson<{ currentPassword?: unknown; newPassword?: unknown }>(request);
  const input: { sessionId: string; newPassword: string; currentPassword?: string } = {
    sessionId: session.id,
    newPassword: typeof body.newPassword === "string" ? body.newPassword : "",
  };
  if (typeof body.currentPassword === "string") input.currentPassword = body.currentPassword;
  unwrap(await authStub(env).setPassword(input));
  return json({ ok: true });
});

// Two-factor sign-in (Profile > Security, auth/totp.ts)

route("GET", "/api/auth/two-factor", async (request, env) => {
  const { user } = await authenticateSession(request, env);
  return json(await authStub(env).twoFactorStatus(user.id));
});

route("POST", "/api/auth/two-factor", async (request, env) => {
  const { session } = await authenticateSession(request, env);
  const body = await readJson<{ key?: unknown; code?: unknown; password?: unknown }>(request);
  const password = typeof body.password === "string" ? body.password : undefined;
  const input = { sessionId: session.id, key: body.key, code: givenCode(body) ?? "", password };
  return json(unwrap(await authStub(env).turnOnTwoFactor(input)), { status: 201 });
});

route("POST", "/api/auth/two-factor/turn-off", async (request, env) => {
  const { user } = await authenticateSession(request, env);
  const body = await readJson<{ code?: unknown }>(request);
  unwrap(await authStub(env).turnOffTwoFactor(user.id, givenCode(body) ?? ""));
  return new Response(null, { status: 204 });
});

route("GET", "/api/auth/email-preferences", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json(await authStub(env).emailPreferences(user.id));
});

route("PATCH", "/api/auth/email-preferences", async (request, env) => {
  const { user } = await authenticate(request, env);
  const body = await readJson<Record<string, unknown>>(request);
  const changes = Object.fromEntries(
    EMAIL_KINDS.filter((kind) => typeof body[kind] === "boolean").map((kind) => [kind, body[kind]])
  ) as Partial<TEmailPreferences>;
  return json(await authStub(env).setEmailPreferences(user.id, changes));
});

route("POST", "/api/auth/logout", async (request, env) => {
  try {
    const { session } = await authenticateSession(request, env);
    await authStub(env).logout(session.id);
    sessionCache.delete(session.id); // best-effort on this isolate; others clear at the TTL
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
  }
  return json({ ok: true }, { headers: { "set-cookie": sessionCookie(env.APP_ORIGIN, "", 0) } });
});

// Personal API tokens
// The paths and field names of the settings screen, so it calls these directly. A token works
// like its owner's session on the API above and below, except for the session-only routes.

const isoOrNull = (seconds: number | null) => (seconds === null ? null : new Date(seconds * 1000).toISOString());

const toPlaneToken = (token: TApiToken) => ({
  id: token.id,
  label: token.label,
  description: token.description,
  created_at: new Date(token.createdAt * 1000).toISOString(),
  updated_at: new Date(token.createdAt * 1000).toISOString(),
  expired_at: isoOrNull(token.expiresAt),
  last_used: isoOrNull(token.lastUsedAt),
  is_active: token.expiresAt === null || token.expiresAt > Date.now() / 1000,
  user: token.userId,
  created_by: token.userId,
  updated_by: token.userId,
  user_type: 0,
  workspace: "",
});

route("GET", "/api/users/api-tokens{/}?", async (request, env) => {
  const { user } = await authenticateSession(request, env);
  return json((await authStub(env).listApiTokens(user.id)).map(toPlaneToken));
});

route("POST", "/api/users/api-tokens{/}?", async (request, env) => {
  const { user, session } = await authenticateSession(request, env);
  const body = await readJson<{ label?: unknown; description?: unknown; expired_at?: unknown }>(request);
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 255) : "";
  if (!label) throw new HttpError(400, "label_required");
  let expiresAt: number | null = null;
  if (body.expired_at !== null && body.expired_at !== undefined) {
    const ms = typeof body.expired_at === "string" ? Date.parse(body.expired_at) : Number.NaN;
    if (Number.isNaN(ms)) throw new HttpError(400, "invalid_expiry");
    expiresAt = Math.floor(ms / 1000);
  }
  const description = typeof body.description === "string" ? body.description.slice(0, 2000) : "";
  const created = unwrap(
    await authStub(env).createApiToken(user.id, { label, description, expiresAt, sessionId: session.id })
  );
  return json({ ...toPlaneToken(created), token: created.token }, { status: 201 });
});

route("DELETE", "/api/users/api-tokens/:id{/}?", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  if (!(await authStub(env).deleteApiToken(user.id, params.id!))) throw new HttpError(404, "not_found");
  return new Response(null, { status: 204 });
});
