// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
//
// Qwertyqas is free software: you can redistribute it and/or modify it under the terms of the
// GNU Affero General Public License version 3. It is based on Plane (https://plane.so),
// Copyright (c) 2023-present Plane Software, Inc. The source is published at SOURCE_URL.

// Request-routing Worker: authenticates, resolves the workspace, and hands off to Durable Objects.
// It does no password hashing and holds no state, so it stays inside the Workers Free CPU budget.

import type { TSession, TUser } from "./auth/auth-do";
import { authStub, workspaceStub } from "./auth/stub";
import { signSessionToken, verifySessionToken } from "./auth/tokens";
import type { Env } from "./env";
import {
  assertSameOrigin,
  errorResponse,
  getCookie,
  HttpError,
  json,
  normaliseEmail,
  normaliseSlug,
  readJson,
  SESSION_COOKIE,
  sessionCookie,
} from "./http";
import { presignDownload, presignUpload } from "./r2";
import type { TResult } from "./sql";
import { USER_HEADER } from "./workspace/workspace-do";

export { AuthDO } from "./auth/auth-do";
export { WorkspaceDO } from "./workspace/workspace-do";

const unwrap = <T>(result: TResult<T>): T => {
  if (!result.ok) throw new HttpError(result.status, result.code);
  return result.value;
};

const allowSignup = (env: Env) => env.ALLOW_SIGNUP === "1";

/** Set by Cloudflare on every request; clients cannot override it. Absent only in local tools. */
const clientIp = (request: Request) => request.headers.get("cf-connecting-ip") ?? "unknown";

const signedIn = async (env: Env, result: { user: TUser; session: TSession }, status = 200) => {
  const token = await signSessionToken(
    { sid: result.session.id, uid: result.user.id, exp: result.session.expiresAt },
    env.SESSION_SECRET
  );
  const maxAge = result.session.expiresAt - Math.floor(Date.now() / 1000);
  return json(
    { user: result.user, token },
    { status, headers: { "set-cookie": sessionCookie(env.APP_ORIGIN, token, maxAge) } }
  );
};

/** Session from the cookie (browsers) or an Authorization bearer token (scripts, tests). */
const authenticate = async (request: Request, env: Env) => {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  const claims = await verifySessionToken(bearer ?? getCookie(request, SESSION_COOKIE), env.SESSION_SECRET);
  if (!claims) throw new HttpError(401, "unauthenticated");
  // Signature alone is not enough: the session may have been revoked (logout, password change).
  const current = await authStub(env).getSession(claims.sid);
  if (!current || current.user.id !== claims.uid) throw new HttpError(401, "unauthenticated");
  return current;
};

const resolveWorkspace = async (env: Env, slugParam: string) => {
  const workspace = await authStub(env).resolveWorkspace(normaliseSlug(slugParam));
  if (!workspace) throw new HttpError(404, "workspace_not_found");
  return { workspace, stub: workspaceStub(env, workspace.id) };
};

type TRoute = (request: Request, env: Env, params: Record<string, string>, url: URL) => Promise<Response> | Response;

const routes: [method: string, pattern: URLPattern, handler: TRoute][] = [];
const route = (method: string, pathname: string, handler: TRoute) =>
  routes.push([method, new URLPattern({ pathname }), handler]);

// ---------------------------------------------------------------- public

route("GET", "/api/health", () => json({ ok: true }));

route("GET", "/api/source", (_request, env) =>
  json({
    name: "Qwertyqas",
    license: "AGPL-3.0-only",
    source: env.SOURCE_URL,
    upstream: { name: "Plane", url: "https://github.com/makeplane/plane", copyright: "Plane Software, Inc." },
  })
);

// ---------------------------------------------------------------- auth

route("POST", "/api/auth/signup", async (request, env) => {
  const body = await readJson<{ email?: unknown; password?: unknown; displayName?: unknown }>(request);
  const input: { email: string; password: string; allowSignup: boolean; clientIp: string; displayName?: string } = {
    email: normaliseEmail(body.email),
    password: typeof body.password === "string" ? body.password : "",
    allowSignup: allowSignup(env),
    clientIp: clientIp(request),
  };
  if (typeof body.displayName === "string") input.displayName = body.displayName;
  return signedIn(env, unwrap(await authStub(env).signup(input)), 201);
});

route("POST", "/api/auth/login", async (request, env) => {
  const body = await readJson<{ email?: unknown; password?: unknown }>(request);
  const password = typeof body.password === "string" ? body.password : "";
  if (!password) throw new HttpError(400, "password_required");
  return signedIn(
    env,
    unwrap(await authStub(env).login({ email: normaliseEmail(body.email), password, clientIp: clientIp(request) }))
  );
});

route("POST", "/api/auth/magic-link", async (request, env) => {
  const body = await readJson<{ email?: unknown }>(request);
  unwrap(
    await authStub(env).requestMagicLink({
      email: normaliseEmail(body.email),
      appOrigin: env.APP_ORIGIN,
      allowSignup: allowSignup(env),
      clientIp: clientIp(request),
    })
  );
  return json({ sent: true }, { status: 202 });
});

// POST only: mail scanners prefetch GET links, which would burn a single-use token.
route("POST", "/api/auth/magic-link/verify", async (request, env) => {
  const body = await readJson<{ token?: unknown }>(request);
  if (typeof body.token !== "string" || body.token.length < 20 || body.token.length > 100) {
    throw new HttpError(400, "invalid_or_expired_link");
  }
  const result = unwrap(await authStub(env).verifyMagicLink({ token: body.token, allowSignup: allowSignup(env) }));
  return signedIn(env, result, result.created ? 201 : 200);
});

route("GET", "/api/auth/me", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ user });
});

route("POST", "/api/auth/password", async (request, env) => {
  const { session } = await authenticate(request, env);
  const body = await readJson<{ currentPassword?: unknown; newPassword?: unknown }>(request);
  const input: { sessionId: string; newPassword: string; currentPassword?: string } = {
    sessionId: session.id,
    newPassword: typeof body.newPassword === "string" ? body.newPassword : "",
  };
  if (typeof body.currentPassword === "string") input.currentPassword = body.currentPassword;
  unwrap(await authStub(env).setPassword(input));
  return json({ ok: true });
});

route("POST", "/api/auth/logout", async (request, env) => {
  try {
    const { session } = await authenticate(request, env);
    await authStub(env).logout(session.id);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
  }
  return json({ ok: true }, { headers: { "set-cookie": sessionCookie(env.APP_ORIGIN, "", 0) } });
});

// ---------------------------------------------------------------- workspaces

route("GET", "/api/workspaces", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ workspaces: await authStub(env).listWorkspaces(user.id) });
});

route("POST", "/api/workspaces", async (request, env) => {
  const { user } = await authenticate(request, env);
  const body = await readJson<{ slug?: unknown; name?: unknown }>(request);
  const slug = normaliseSlug(body.slug);
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : slug;
  const auth = authStub(env);
  const workspace = unwrap(await auth.registerWorkspace({ slug, name, ownerId: user.id }));
  try {
    unwrap(
      await workspaceStub(env, workspace.id).init({
        workspace,
        owner: { id: user.id, email: user.email, displayName: user.displayName },
      })
    );
  } catch (error) {
    await auth.unregisterWorkspace(workspace.id);
    throw error;
  }
  return json({ workspace: { ...workspace, role: 20 } }, { status: 201 });
});

route("GET", "/api/workspaces/:slug", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.info(user.id)));
});

route("GET", "/api/workspaces/:slug/members", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ members: unwrap(await stub.listMembers(user.id)) });
});

route("POST", "/api/workspaces/:slug/members", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ email?: unknown; role?: unknown }>(request);
  // Check the actor before looking the address up, so non-admins cannot probe for accounts.
  const actorRole = await stub.roleFor(user.id);
  if (actorRole === null) throw new HttpError(403, "not_a_member");
  if (actorRole !== 20) throw new HttpError(403, "admin_required");
  const invitee = await authStub(env).findUserByEmail(normaliseEmail(body.email));
  // Phase 1 adds existing accounts only; email invitations for new people come with phase 6.
  if (!invitee) throw new HttpError(404, "user_not_found");
  const member = unwrap(
    await stub.addMember(user.id, { id: invitee.id, email: invitee.email, displayName: invitee.displayName }, body.role)
  );
  return json({ member }, { status: 201 });
});

route("PATCH", "/api/workspaces/:slug/members/:userId", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ role?: unknown }>(request);
  return json({ member: unwrap(await stub.updateMemberRole(user.id, params.userId!, body.role)) });
});

route("DELETE", "/api/workspaces/:slug/members/:userId", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.removeMember(user.id, params.userId!));
  return json({ ok: true });
});

route("POST", "/api/workspaces/:slug/leave", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.leave(user.id));
  return json({ ok: true });
});

route("POST", "/api/workspaces/:slug/files/upload-url", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const workspace = unwrap(await stub.checkUpload(user.id));
  const body = await readJson<{ fileName?: unknown; contentType?: unknown; size?: unknown }>(request);
  return json(
    await presignUpload(env, {
      workspaceId: workspace.id,
      fileName: body.fileName,
      contentType: body.contentType,
      size: body.size,
    })
  );
});

route("GET", "/api/workspaces/:slug/files/download-url", async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.info(user.id));
  return json(await presignDownload(env, { workspaceId: workspace.id, key: url.searchParams.get("key") }));
});

// Full reload of everything the user may see, with the seq it reflects. Changes go through the
// WebSocket operation stream only; this route is read-only.
route("GET", "/api/workspaces/:slug/snapshot", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.snapshot(user.id)));
});

route("GET", "/api/workspaces/:slug/ws", async (request, env, params) => {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "websocket_required");
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  // Build a fresh request so no client-supplied header can claim an identity.
  const headers = new Headers({ upgrade: "websocket", [USER_HEADER]: user.id });
  return stub.fetch(new Request("https://workspace.internal/ws", { headers }));
});

// ---------------------------------------------------------------- entry point

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const handleApi = async (request: Request, env: Env, url: URL): Promise<Response> => {
  const isWebSocket = request.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (STATE_CHANGING.has(request.method) || isWebSocket) assertSameOrigin(request, env.APP_ORIGIN);
  let methodMismatch = false;
  for (const [method, pattern, handler] of routes) {
    const match = pattern.exec(url);
    if (!match) continue;
    if (method !== request.method) {
      methodMismatch = true;
      continue;
    }
    return handler(request, env, match.pathname.groups as Record<string, string>, url);
  }
  throw new HttpError(methodMismatch ? 405 : 404, methodMismatch ? "method_not_allowed" : "not_found");
};

const withSecurityHeaders = (response: Response) => {
  if (response.status === 101) return response;
  const secured = new Response(response.body, response);
  secured.headers.set("cache-control", "no-store");
  secured.headers.set("x-content-type-options", "nosniff");
  secured.headers.set("referrer-policy", "same-origin");
  return secured;
};

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("not found", { status: 404 });
    }
    try {
      return withSecurityHeaders(await handleApi(request, env, url));
    } catch (error) {
      return withSecurityHeaders(errorResponse(error));
    }
  },
} satisfies ExportedHandler<Env>;
