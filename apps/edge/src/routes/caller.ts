// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Who is calling and what they may do: every route starts with one of these checks.

import { API_TOKEN_PREFIX, type TSession, type TUser } from "../auth/auth-do";
import type { TScope } from "../auth/oauth";
import { timingSafeEqual } from "../auth/password";
import { SessionCache } from "../auth/session-cache";
import { authStub, workspaceStub } from "../auth/stub";
import { signSessionToken, verifySessionToken } from "../auth/tokens";
import type { Env } from "../env";
import { getCookie, HttpError, json, normaliseSlug, SESSION_COOKIE, sessionCookie } from "../http";
import { checkAccess, requirePro, type TProFeature } from "../pro";
import type { TResult } from "../sql";
import { CREDENTIAL_HEADER, USER_HEADER } from "../workspace/workspace-do";

/** The value of a workspace or account call, or its refusal as an HTTP error. */
export const unwrap = <T>(result: TResult<T>): T => {
  if (!result.ok) throw new HttpError(result.status, result.code);
  return result.value;
};

/** Whether anyone may create an account here (ALLOW_SIGNUP). */
export const allowSignup = (env: Env) => env.ALLOW_SIGNUP === "1";

/**
 * Whether this request comes from a server trusted to create accounts (PROVISIONING_KEY). A wrong
 * key is refused rather than ignored, so a misconfigured server finds out.
 */
export const isProvisioner = (request: Request, env: Env) => {
  const given = request.headers.get("x-provisioning-key");
  if (given === null) return false;
  const key = env.PROVISIONING_KEY ?? "";
  if (key.length < 32 || !timingSafeEqual(given, key)) throw new HttpError(403, "invalid_provisioning_key");
  return true;
};

/** Set by Cloudflare on every request; clients cannot override it. Absent only in local tools. */
export const clientIp = (request: Request) => request.headers.get("cf-connecting-ip") ?? "unknown";

/**
 * Joins the workspaces this person was invited to by email (auth/auth-do.ts takeInvitations). Runs on
 * every sign-in; an invitation whose inviter is no longer an admin is dropped.
 */
const acceptInvitations = async (env: Env, user: TUser, invitationId?: string) => {
  for (const invitation of await authStub(env).takeInvitations(user.email, invitationId)) {
    // oxlint-disable-next-line no-await-in-loop -- one workspace object at a time
    const result = await workspaceStub(env, invitation.workspaceId).addMember(
      invitation.invitedBy,
      { id: user.id, email: user.email, displayName: user.displayName, avatarUrl: user.avatarUrl },
      invitation.role
    );
    if (!result.ok && result.code !== "already_a_member") console.error("invitation not accepted", result.code);
  }
};

/** After any sign-in: pending invitations are joined and the session notes its browser. */
export const afterSignIn = async (
  request: Request,
  env: Env,
  user: TUser,
  session: TSession,
  invitationId?: string
) => {
  await acceptInvitations(env, user, invitationId);
  await authStub(env).tagSession(session.id, request.headers.get("user-agent") ?? "");
};

/** The answer to a successful sign-in: the person, a session token and its cookie. */
export const signedIn = async (
  request: Request,
  env: Env,
  result: { user: TUser; session: TSession },
  status = 200,
  invitationId?: string
) => {
  await afterSignIn(request, env, result.user, result.session, invitationId);
  const token = await signSessionToken(
    { sid: result.session.id, uid: result.user.id, exp: result.session.expiresAt },
    env
  );
  const maxAge = result.session.expiresAt - Math.floor(Date.now() / 1000);
  return json(
    { user: result.user, token },
    { status, headers: { "set-cookie": sessionCookie(env.APP_ORIGIN, token, maxAge) } }
  );
};

// Most authenticated requests hit this instead of the global AuthDO. The 30s TTL bounds how long
// a revoked session (logout, password change) keeps working on an isolate that cached it.
const SESSION_CACHE_TTL_MS = 30_000;
export const sessionCache = new SessionCache<{ user: TUser; session: TSession }>(SESSION_CACHE_TTL_MS, 10_000);

/**
 * Who is calling: a session from the cookie (browsers) or a bearer token (scripts, tests), or a
 * personal API token. API tokens get `session: null` and a `tokenId`; see authenticateSession.
 */
const identify = async (
  request: Request,
  env: Env
): Promise<{ user: TUser; session: TSession } | { user: TUser; session: null; tokenId: string; scope: TScope }> => {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (bearer?.startsWith(API_TOKEN_PREFIX)) {
    const owner = await authStub(env).userForApiToken(bearer);
    if (!owner) throw new HttpError(401, "unauthenticated");
    // An app approved for MCP alone gets no further than its addresses.
    if (owner.scope !== "api" && !new URL(request.url).pathname.startsWith("/api/v1/mcp"))
      throw new HttpError(403, "insufficient_scope");
    return { ...owner, session: null };
  }
  const claims = await verifySessionToken(bearer ?? getCookie(request, SESSION_COOKIE), env);
  if (!claims) throw new HttpError(401, "unauthenticated");
  // Signature alone is not enough: the session may have been revoked (logout, password change).
  // The cache lets most requests skip the hop to the global AuthDO; session-cache.ts covers the lag.
  const cached = sessionCache.get(claims.sid);
  if (cached && cached.user.id === claims.uid) return cached;
  const current = await authStub(env).getSession(claims.sid);
  if (!current || current.user.id !== claims.uid) {
    sessionCache.delete(claims.sid);
    throw new HttpError(401, "unauthenticated");
  }
  sessionCache.set(claims.sid, current);
  return current;
};

/** Who is calling, refused when the workspace the address names has access rules that shut them out. */
export const authenticate = async (request: Request, env: Env) => {
  const caller = await identify(request, env);
  const url = new URL(request.url);
  const slug = /^\/api\/(?:v1\/)?workspaces\/([^/]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get("workspaceSlug");
  if (slug) await checkAccess(env, request, caller, normaliseSlug(decodeURIComponent(slug)));
  return caller;
};

/** A fresh request for a workspace's sockets, so no client-supplied header can claim an identity. */
export const socketRequest = async (request: Request, env: Env, path: string) => {
  const caller = await authenticate(request, env);
  const headers = new Headers({
    upgrade: "websocket",
    [USER_HEADER]: caller.user.id,
    [CREDENTIAL_HEADER]: caller.session ? caller.session.id : caller.tokenId,
  });
  return new Request(`https://workspace.internal${path}`, { headers });
};

/** A signed-in person, not an API token: for account changes, token management and secrets. */
export const authenticateSession = async (request: Request, env: Env) => {
  const { user, session } = await authenticate(request, env);
  if (!session) throw new HttpError(403, "session_required");
  return { user, session };
};

/** The workspace with this address name and the object that holds its data; 404 when there is none. */
export const resolveWorkspace = async (env: Env, slugParam: string) => {
  const workspace = await authStub(env).resolveWorkspace(normaliseSlug(slugParam));
  if (!workspace) throw new HttpError(404, "workspace_not_found");
  return { workspace, stub: workspaceStub(env, workspace.id) };
};

/** The caller, refused unless they are an admin of this workspace. */
export const requireWorkspaceAdmin = async (request: Request, env: Env, slug: string) => {
  const { user, session } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, slug);
  const role = await stub.roleFor(user.id);
  if (role === null) throw new HttpError(403, "not_a_member");
  if (role !== 20) throw new HttpError(403, "admin_required");
  return { user, session, workspace, stub };
};

/** An admin of a workspace whose plan has this feature. */
export const requireProAdmin = async (request: Request, env: Env, slug: string, feature: TProFeature) => {
  const admin = await requireWorkspaceAdmin(request, env, slug);
  await requirePro(env, admin.workspace.id, feature);
  return admin;
};

/** A sign-in by email link or Google proved the address; a password alone did not. */
export const provedEmail = (session: TSession | null) =>
  session?.method === "magic_link" || session?.method === "google" || session?.method === "sso";

/** The caller, refused unless they run this copy of Incursion. */
export const requireInstanceAdmin = async (request: Request, env: Env) => {
  const { user } = await authenticateSession(request, env);
  if (!user.isInstanceAdmin) throw new HttpError(403, "instance_admin_required");
  return user;
};
