// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
//
// Incursion is free software: you can redistribute it and/or modify it under the terms of the
// GNU Affero General Public License version 3. It is based on Plane (https://plane.so),
// Copyright (c) 2023-present Plane Software, Inc. The source is published at SOURCE_URL.

// Request-routing Worker: authenticates, resolves the workspace, and hands off to Durable Objects.
// It does no password hashing and holds no state, so it stays inside the Workers Free CPU budget.

import {
  API_TOKEN_PREFIX,
  EMAIL_KINDS,
  type TApiToken,
  type TEmailPreferences,
  type TSession,
  type TUser,
  type TWorkspaceCreation,
  type TWorkspaceMode,
  WORKSPACE_CREATION,
  WORKSPACE_MODES,
} from "./auth/auth-do";
import { timingSafeEqual } from "./auth/password";
import { vapidKeys } from "./auth/push";
import { authStub, workspaceStub } from "./auth/stub";
import { SessionCache } from "./auth/session-cache";
import {
  exchangeCode,
  googleAuthUrl,
  googleEnabled,
  googleSignupAllowed,
  idTokenPerson,
  OAUTH_COOKIE,
  OAUTH_COOKIE_SECONDS,
  oauthCookieValue,
  parseOauthCookie,
  safeNextPath,
  type TGoogleClient,
  type TOauthPurpose,
} from "./auth/google";
import {
  addGithubWebhook,
  githubRepositories,
  githubRepositoriesUrl,
  gitlabRepositories,
  gitlabRepositoriesUrl,
  isGithubRepository,
} from "./auth/repositories";
import {
  exchangeGitHubCode,
  GITHUB_OAUTH_COOKIE,
  githubAuthUrl,
  githubEnabled,
  githubPerson,
  type TGitHubClient,
} from "./auth/github";
import {
  exchangeGitLabCode,
  GITLAB_OAUTH_COOKIE,
  gitlabAuthUrl,
  gitlabEnabled,
  gitlabPerson,
  type TGitLabClient,
} from "./auth/gitlab";
import { CHAT_APPS, CHAT_COOKIE, chatAddress, chatAuthUrl } from "./auth/chat";
import {
  answerUrl,
  checkRequest,
  mcpChallenge,
  oauthMetadata,
  registerClient,
  REQUEST_FIELDS,
  returnsTo,
  SCOPES,
  type TScope,
} from "./auth/oauth";
import { approvalPage, messagePage } from "./auth/page";
import {
  authorizeUrl,
  discover,
  exchangeCode as exchangeOidcCode,
  idTokenPerson as oidcPerson,
  pkceChallenge,
  randomToken as oidcRandom,
  SSO_COOKIE,
  SSO_COOKIE_SECONDS,
} from "./auth/oidc";
import { seal, unseal } from "./seal";
import { checkAccess, domainRecord, hasDomainRecord, hasPro, requirePro, type TProFeature } from "./pro";
import { randomToken, signSessionToken, verifySessionToken } from "./auth/tokens";
import { jwks } from "./keys";
import type { Env } from "./env";
import {
  assertSameOrigin,
  errorResponse,
  getCookie,
  HttpError,
  json,
  normaliseEmail,
  normaliseSlug,
  MAX_JSON_BYTES,
  readBody,
  readJson,
  SESSION_COOKIE,
  sessionCookie,
} from "./http";
import { inboundAddress, receiveEmail } from "./inbound-email";
import { customerInput } from "./customers";
import { CLIENT_SCHEMA_VERSION } from "@plane/edge-sync";
import { AUTH_MIGRATIONS } from "./auth/schema";
import { defaultDeps, sendAlert } from "./ops/alerts";
import { COMPATIBILITY_DATE, redact, redactPath } from "./ops/diagnostics";
import { PROTOCOL_VERSION } from "./workspace/protocol";
import { WORKSPACE_SCHEMA_VERSION } from "./workspace/schema";
import { authBackupKey, EXPORT_DAYS, exportKey, workspaceBackupKey } from "./ops/backup";
import { runRestoreTest } from "./ops/restore-test";
import { runScheduled } from "./ops/scheduled";
import {
  EDITOR_FOLDER,
  editorAssetKey,
  MAX_UPLOAD_BYTES,
  presignDownload,
  presignUpload,
  safeFileName,
  workspacePrefix,
} from "./r2";
/** A whole doc in base64 plus its html preview. */
const MAX_PAGE_SAVE_BYTES = 4 * 1024 * 1024;
/** An AI chat's whole history, which the browser sends with each message. */
const MAX_CHAT_BYTES = MAX_JSON_BYTES;
/** The public contact form: a name, an address and a short message. */
const MAX_CONTACT_BYTES = 64 * 1024;
import { fail, type TResult } from "./sql";
import { MAX_HOOK_BYTES, sha256Hex, verifiedProviders, webhookSecret } from "./workspace/hooks";
import { isId } from "./workspace/sync/validate";
import { normalizeCommentFields, normalizeWorkItemFields } from "./workspace/rest";
import { handleMcp } from "./mcp/handler";
import type { TEffort } from "./agent/providers";
import type { TAgentEvent } from "./agent/run";
import { CREDENTIAL_HEADER, USER_HEADER } from "./workspace/workspace-do";
import { PUBLIC_PAGE_HEADERS, renderBoard, renderDiscover, renderDoc, renderItem } from "./public-board";
import { PAGE_ANCHOR } from "./workspace/page-extras";

export { AuthDO } from "./auth/auth-do";
export { WorkspaceDO } from "./workspace/workspace-do";

const unwrap = <T>(result: TResult<T>): T => {
  if (!result.ok) throw new HttpError(result.status, result.code);
  return result.value;
};

const allowSignup = (env: Env) => env.ALLOW_SIGNUP === "1";

/**
 * Whether this request comes from a server trusted to create accounts (PROVISIONING_KEY). A wrong
 * key is refused rather than ignored, so a misconfigured server finds out.
 */
const isProvisioner = (request: Request, env: Env) => {
  const given = request.headers.get("x-provisioning-key");
  if (given === null) return false;
  const key = env.PROVISIONING_KEY ?? "";
  if (key.length < 32 || !timingSafeEqual(given, key)) throw new HttpError(403, "invalid_provisioning_key");
  return true;
};

/** Set by Cloudflare on every request; clients cannot override it. Absent only in local tools. */
const clientIp = (request: Request) => request.headers.get("cf-connecting-ip") ?? "unknown";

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
const afterSignIn = async (request: Request, env: Env, user: TUser, session: TSession, invitationId?: string) => {
  await acceptInvitations(env, user, invitationId);
  await authStub(env).tagSession(session.id, request.headers.get("user-agent") ?? "");
};

const signedIn = async (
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
const sessionCache = new SessionCache<{ user: TUser; session: TSession }>(SESSION_CACHE_TTL_MS, 10_000);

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
const authenticate = async (request: Request, env: Env) => {
  const caller = await identify(request, env);
  const url = new URL(request.url);
  const slug = /^\/api\/(?:v1\/)?workspaces\/([^/]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get("workspaceSlug");
  if (slug) await checkAccess(env, request, caller, normaliseSlug(decodeURIComponent(slug)));
  return caller;
};

/** A fresh request for a workspace's sockets, so no client-supplied header can claim an identity. */
const socketRequest = async (request: Request, env: Env, path: string) => {
  const caller = await authenticate(request, env);
  const headers = new Headers({
    upgrade: "websocket",
    [USER_HEADER]: caller.user.id,
    [CREDENTIAL_HEADER]: caller.session ? caller.session.id : caller.tokenId,
  });
  return new Request(`https://workspace.internal${path}`, { headers });
};

/** A signed-in person, not an API token: for account changes, token management and secrets. */
const authenticateSession = async (request: Request, env: Env) => {
  const { user, session } = await authenticate(request, env);
  if (!session) throw new HttpError(403, "session_required");
  return { user, session };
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

// Public

route("GET", "/api/health", () => json({ ok: true }));

// On your own computer the sign-in screen shows every choice, with or without keys, and
// signInNotSetUp explains the ones that have none.
const onThisComputer = (env: Env) => ["localhost", "127.0.0.1"].includes(new URL(env.APP_ORIGIN).hostname);
const signInNotSetUp = (label: string) =>
  messagePage(
    `${label} sign-in needs its keys`,
    `This copy of Incursion has no ${label} keys yet, so use your email and password. To turn it on, follow "${label} sign-in" in docs/operations.md.`,
    404
  );

// Public: what the sign-in screen should offer.
route("GET", "/api/auth/config", (_request, env) =>
  json({
    allowSignup: allowSignup(env),
    googleEnabled: googleEnabled(env) || onThisComputer(env),
    githubEnabled: githubEnabled(env) || onThisComputer(env),
    gitlabEnabled: gitlabEnabled(env) || onThisComputer(env),
    customersEnabled: Boolean(env.CUSTOMERS),
    proEnabled: Boolean(env.PRO),
    // For the Integrations page: what connects with one approval here.
    connect: { slack: CHAT_APPS.slack.client(env) !== null, discord: CHAT_APPS.discord.client(env) !== null },
    slackAppUrl: env.SLACK_APP_URL || null,
  })
);

route("GET", "/api/source", (_request, env) =>
  json({
    name: "Incursion",
    license: "AGPL-3.0-only",
    source: env.SOURCE_URL,
    upstream: { name: "Plane", url: "https://github.com/makeplane/plane", copyright: "Plane Software, Inc." },
  })
);

// Auth

route("POST", "/api/auth/signup", async (request, env) => {
  const body = await readJson<{
    email?: unknown;
    password?: unknown;
    displayName?: unknown;
    invitationId?: unknown;
  }>(request);
  // From the invitation's link (createInvitation).
  const invitationId = typeof body.invitationId === "string" ? body.invitationId : undefined;
  const input: { email: string; password: string; allowSignup: boolean; clientIp: string; displayName?: string } = {
    email: normaliseEmail(body.email),
    password: typeof body.password === "string" ? body.password : "",
    allowSignup: allowSignup(env),
    clientIp: clientIp(request),
  };
  if (typeof body.displayName === "string") input.displayName = body.displayName;
  return signedIn(request, env, unwrap(await authStub(env).signup(input)), 201, invitationId);
});

/** The two-factor code sent with a sign-in. Without one, an account that has it on answers two_factor_required. */
const givenCode = (body: { code?: unknown }) => (typeof body.code === "string" ? body.code.slice(0, 100) : undefined);

route("POST", "/api/auth/login", async (request, env) => {
  const body = await readJson<{ email?: unknown; password?: unknown; code?: unknown }>(request);
  const password = typeof body.password === "string" ? body.password : "";
  if (!password) throw new HttpError(400, "password_required");
  const input = { email: normaliseEmail(body.email), password, code: givenCode(body), clientIp: clientIp(request) };
  return signedIn(request, env, unwrap(await authStub(env).login(input)));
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
  const body = await readJson<{ token?: unknown; code?: unknown }>(request);
  if (typeof body.token !== "string" || body.token.length < 20 || body.token.length > 100) {
    throw new HttpError(400, "invalid_or_expired_link");
  }
  const input = { token: body.token, allowSignup: allowSignup(env), code: givenCode(body) };
  const result = unwrap(await authStub(env).verifyMagicLink(input));
  return signedIn(request, env, result, result.created ? 201 : 200);
});

// Google (auth/google.ts)

const googleClient = (env: Env): TGoogleClient => {
  if (!googleEnabled(env)) throw new HttpError(404, "google_not_configured");
  return { GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID!, GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET! };
};

const oauthCookie = (env: Env, value: string, maxAge: number) =>
  `${OAUTH_COOKIE}=${encodeURIComponent(value)}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${env.APP_ORIGIN.startsWith("https://") ? "; Secure" : ""}`;

/** The end of a Google round trip that could not finish: a branded page, and the state cookie cleared. */
const googleProblem = (env: Env, message: string, status = 400) =>
  messagePage(
    "Couldn't sign you in",
    message,
    status,
    { "set-cookie": oauthCookie(env, "", 0) },
    { href: "/api/auth/google/start", label: "Try Google again" }
  );

/** The state of a sign-in already under way, so a second click (or a second tab) shares it rather
 * than replacing it and making the first one's return look expired. */
const reuseState = (request: Request, cookieName: string, purpose: TOauthPurpose) => {
  const saved = parseOauthCookie(getCookie(request, cookieName));
  return saved?.purpose === purpose ? saved.state : randomToken(24);
};

// Starts "Continue with Google" (purpose=signin) or, for an instance admin, connecting the Gmail
// account app email is sent from (purpose=gmail).
route("GET", "/api/auth/google/start", async (request, env, _params, url) => {
  if (!googleEnabled(env)) return signInNotSetUp("Google");
  const client = googleClient(env);
  const purpose = url.searchParams.get("purpose") === "gmail" ? "gmail" : "signin";
  if (purpose === "gmail") await requireInstanceAdmin(request, env);
  const state = reuseState(request, OAUTH_COOKIE, purpose);
  const value = oauthCookieValue(state, purpose, safeNextPath(url.searchParams.get("next_path")));
  return new Response(null, {
    status: 302,
    headers: {
      location: googleAuthUrl(client, env.APP_ORIGIN, purpose, state),
      "set-cookie": oauthCookie(env, value, OAUTH_COOKIE_SECONDS),
    },
  });
});

route("GET", "/api/auth/google/callback", async (request, env, _params, url) => {
  const client = googleClient(env);
  const saved = parseOauthCookie(getCookie(request, OAUTH_COOKIE));
  if (!saved || url.searchParams.get("state") !== saved.state) {
    return googleProblem(env, "This Google sign-in expired or was started in another browser. Please start again.");
  }
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) return googleProblem(env, "Google sign-in was cancelled.");
  let person: ReturnType<typeof idTokenPerson>;
  let refreshToken: string | undefined;
  try {
    const tokens = await exchangeCode(client, env.APP_ORIGIN, code);
    person = idTokenPerson(tokens.id_token, client.GOOGLE_CLIENT_ID, Math.floor(Date.now() / 1000));
    refreshToken = tokens.refresh_token;
  } catch {
    return googleProblem(env, "Google could not confirm the sign-in. Please try again.", 502);
  }
  if (!person) return googleProblem(env, "Google did not confirm a verified email address for this account.");

  if (saved.purpose === "gmail") {
    const admin = await requireInstanceAdmin(request, env);
    if (!refreshToken) return googleProblem(env, "Google did not grant permission to send email. Please try again.");
    unwrap(await authStub(env).setGmailSender(admin.id, person.email, refreshToken));
    const headers = new Headers({ location: "/?gmail_connected=1" });
    headers.append("set-cookie", oauthCookie(env, "", 0));
    return new Response(null, { status: 302, headers });
  }

  const result = await authStub(env).signInWithGoogle({
    email: person.email,
    name: person.name,
    allowSignup: googleSignupAllowed(env),
    clientIp: clientIp(request),
  });
  if (!result.ok) {
    return googleProblem(
      env,
      result.code === "signup_disabled"
        ? "No account uses this Google address, and sign-ups are closed. Ask a workspace admin to let you in."
        : result.code === "sso_required"
          ? "Your company signs in with single sign-on. Use 'Log in with single sign-on' instead."
          : "Too many sign-ups from this network. Please try again later.",
      result.status
    );
  }
  const { user, session } = result.value;
  await afterSignIn(request, env, user, session);
  const token = await signSessionToken({ sid: session.id, uid: user.id, exp: session.expiresAt }, env);
  const headers = new Headers({ location: saved.next });
  headers.append("set-cookie", sessionCookie(env.APP_ORIGIN, token, session.expiresAt - Math.floor(Date.now() / 1000)));
  headers.append("set-cookie", oauthCookie(env, "", 0));
  return new Response(null, { status: 302, headers });
});

// GitHub and GitLab (auth/github.ts, auth/gitlab.ts): the same browser round trip, guarded by a
// random state that must match an HttpOnly cookie set when the flow started.

type TCodeSignIn = {
  id: "github" | "gitlab";
  label: string;
  cookie: string;
  enabled: (env: Env) => boolean;
  authUrl: (env: Env, state: string) => string;
  person: (env: Env, code: string) => Promise<{ email: string; name: string } | null>;
  /** The same round trip, to list the repositories of someone already signed in (auth/repositories.ts). */
  repositoriesUrl: (env: Env, state: string) => string;
  repositories: (env: Env, code: string) => Promise<string[]>;
  /** The same again, to add a connection's webhook to its repository. Only GitHub: GitLab would need full access. */
  addWebhook?: (env: Env, code: string, hook: { repository: string; url: string; secret: string }) => Promise<number>;
};

/** Where a person's repository names are kept: sealed, beside their AI keys, which /ai-keys never lists. */
const repositoriesKey = (id: string) => `${id}-repositories`;

const codeSignInRoutes = (p: TCodeSignIn) => {
  const cookie = (env: Env, value: string, maxAge: number) =>
    `${p.cookie}=${encodeURIComponent(value)}; Path=/api/auth/${p.id}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${env.APP_ORIGIN.startsWith("https://") ? "; Secure" : ""}`;
  const problem = (env: Env, message: string, status = 400) =>
    messagePage(
      "Couldn't sign you in",
      message,
      status,
      { "set-cookie": cookie(env, "", 0) },
      { href: `/api/auth/${p.id}/start`, label: `Try ${p.label} again` }
    );
  const configured = (env: Env) => {
    if (!p.enabled(env)) throw new HttpError(404, `${p.id}_not_configured`);
  };
  const saveRepositories = async (request: Request, env: Env, code: string | null) => {
    const { user } = await authenticateSession(request, env);
    const done = { "set-cookie": cookie(env, "", 0) };
    const retry = { href: `/api/auth/${p.id}/start?purpose=repositories`, label: `Try ${p.label} again` };
    const failed = (message: string, status: number) =>
      messagePage(`Couldn't connect ${p.label}`, message, status, done, retry);
    if (!code) return failed(`${p.label} did not give access to your repositories.`, 400);
    let names: string[];
    try {
      names = await p.repositories(env, code);
    } catch {
      return failed(`${p.label} could not list your repositories. Please try again.`, 502);
    }
    await authStub(env).setAiKey(user.id, repositoriesKey(p.id), JSON.stringify(names));
    const message = "You can choose from your repositories now. Close this window to go back.";
    return messagePage(`${p.label} is connected`, message, 200, done, undefined, "repositories");
  };

  /** `connection` is /<workspace>/<connection id>. Only whoever made the connection can add its webhook. */
  const addWebhook = async (request: Request, env: Env, code: string | null, connection: string) => {
    const { user } = await authenticateSession(request, env);
    const [, slug = "", integrationId = ""] = connection.split("/");
    const { workspace, stub } = await resolveWorkspace(env, slug);
    const hook = isId(integrationId) ? await stub.hookOf(integrationId) : null;
    if (!p.addWebhook || hook?.owner !== user.id || hook.provider !== p.id) throw new HttpError(404, "not_found");
    const done = { "set-cookie": cookie(env, "", 0) };
    const again = new URLSearchParams({ purpose: "webhook", next_path: connection });
    const retry = { href: `/api/auth/${p.id}/start?${again}`, label: `Try ${p.label} again` };
    const failed = (message: string, status: number) =>
      messagePage(`Couldn't connect ${hook.repository}`, message, status, done, retry);
    if (!isGithubRepository(hook.repository))
      return failed(`${hook.repository} is not a repository on ${p.label}. Use its owner/name path.`, 400);
    if (!code) return failed(`${p.label} did not give access to the repository.`, 400);
    let status: number;
    try {
      status = await p.addWebhook(env, code, {
        repository: hook.repository,
        url: new URL(`/api/agile-hooks/${workspace.id}/${integrationId}`, env.APP_ORIGIN).href,
        secret: await webhookSecret(env.SESSION_SECRET, workspace.id, integrationId),
      });
    } catch {
      return failed(`${p.label} did not answer. Please try again.`, 502);
    }
    if (status === 403 || status === 404)
      return failed(`Only an admin of ${hook.repository} on ${p.label} can connect it. Check its name, too.`, 400);
    if (status !== 201)
      return failed(`${p.label} refused the webhook. It may be there already: look in the repository's settings.`, 502);
    const message = "Its pull requests and issues reach Incursion now. Close this window to go back.";
    return messagePage(`${hook.repository} is connected`, message, 200, done, undefined, "webhook");
  };

  route("GET", `/api/auth/${p.id}/start`, async (request, env, _params, url) => {
    if (!p.enabled(env)) return signInNotSetUp(p.label);
    const asked = url.searchParams.get("purpose");
    const purpose = asked === "repositories" || (asked === "webhook" && p.addWebhook) ? asked : "signin";
    if (purpose !== "signin") await authenticateSession(request, env);
    const state = reuseState(request, p.cookie, purpose);
    const value = oauthCookieValue(state, purpose, safeNextPath(url.searchParams.get("next_path")));
    const location = purpose === "signin" ? p.authUrl(env, state) : p.repositoriesUrl(env, state);
    return new Response(null, {
      status: 302,
      headers: { location, "set-cookie": cookie(env, value, OAUTH_COOKIE_SECONDS) },
    });
  });

  route("GET", `/api/auth/${p.id}/callback`, async (request, env, _params, url) => {
    configured(env);
    const saved = parseOauthCookie(getCookie(request, p.cookie));
    if (!saved || url.searchParams.get("state") !== saved.state) {
      return problem(env, `This ${p.label} sign-in expired or was started in another browser. Please start again.`);
    }
    const code = url.searchParams.get("error") ? null : url.searchParams.get("code");
    if (saved.purpose === "repositories") return saveRepositories(request, env, code);
    if (saved.purpose === "webhook") return addWebhook(request, env, code, saved.next);
    if (!code) return problem(env, `${p.label} sign-in was cancelled.`);
    let person: { email: string; name: string } | null;
    try {
      person = await p.person(env, code);
    } catch {
      return problem(env, `${p.label} could not confirm the sign-in. Please try again.`, 502);
    }
    if (!person) {
      return problem(
        env,
        `Your ${p.label} account has no verified primary email. Verify one on ${p.label}, then try again.`
      );
    }
    const result = await authStub(env).signInWithProvider(
      { email: person.email, name: person.name, allowSignup: allowSignup(env), clientIp: clientIp(request) },
      p.id
    );
    if (!result.ok) {
      const message =
        result.code === "signup_disabled"
          ? `No account uses this ${p.label} email, and sign-ups are closed. Ask a workspace admin to let you in.`
          : result.code === "sso_required"
            ? "Your company signs in with single sign-on. Use 'Log in with single sign-on' instead."
            : "Too many sign-ups from this network. Please try again later.";
      return problem(env, message, result.status);
    }
    const { user, session } = result.value;
    await afterSignIn(request, env, user, session);
    const token = await signSessionToken({ sid: session.id, uid: user.id, exp: session.expiresAt }, env);
    const headers = new Headers({ location: saved.next });
    headers.append(
      "set-cookie",
      sessionCookie(env.APP_ORIGIN, token, session.expiresAt - Math.floor(Date.now() / 1000))
    );
    headers.append("set-cookie", cookie(env, "", 0));
    return new Response(null, { status: 302, headers });
  });
};

const githubClient = (env: Env): TGitHubClient => ({
  GITHUB_OAUTH_CLIENT_ID: env.GITHUB_OAUTH_CLIENT_ID!,
  GITHUB_OAUTH_CLIENT_SECRET: env.GITHUB_OAUTH_CLIENT_SECRET!,
});
codeSignInRoutes({
  id: "github",
  label: "GitHub",
  cookie: GITHUB_OAUTH_COOKIE,
  enabled: githubEnabled,
  authUrl: (env, state) => githubAuthUrl(githubClient(env), env.APP_ORIGIN, state),
  person: async (env, code) => githubPerson(await exchangeGitHubCode(githubClient(env), env.APP_ORIGIN, code)),
  repositoriesUrl: (env, state) => githubRepositoriesUrl(githubClient(env), env.APP_ORIGIN, state),
  repositories: (env, code) => githubRepositories(githubClient(env), env.APP_ORIGIN, code),
  addWebhook: (env, code, hook) => addGithubWebhook(githubClient(env), env.APP_ORIGIN, code, hook),
});

const gitlabClient = (env: Env): TGitLabClient => ({
  GITLAB_OAUTH_CLIENT_ID: env.GITLAB_OAUTH_CLIENT_ID!,
  GITLAB_OAUTH_CLIENT_SECRET: env.GITLAB_OAUTH_CLIENT_SECRET!,
});
codeSignInRoutes({
  id: "gitlab",
  label: "GitLab",
  cookie: GITLAB_OAUTH_COOKIE,
  enabled: gitlabEnabled,
  authUrl: (env, state) => gitlabAuthUrl(gitlabClient(env), env.APP_ORIGIN, state),
  person: async (env, code) => gitlabPerson(await exchangeGitLabCode(gitlabClient(env), env.APP_ORIGIN, code)),
  repositoriesUrl: (env, state) => gitlabRepositoriesUrl(gitlabClient(env), env.APP_ORIGIN, state),
  repositories: (env, code) => gitlabRepositories(gitlabClient(env), env.APP_ORIGIN, code),
});

// A Slack or Discord channel, connected with one approval (auth/chat.ts). It happens in a window of its
// own, which hands the channel's address to the Integrations page that opened it.

const chatApp = (env: Env, id: string | undefined) => {
  if (id !== "slack" && id !== "discord") throw new HttpError(404, "not_found");
  const client = CHAT_APPS[id].client(env);
  if (!client) throw new HttpError(404, `${id}_not_configured`);
  return { id, client, label: CHAT_APPS[id].label } as const;
};
const chatCookie = (env: Env, value: string, maxAge: number) =>
  `${CHAT_COOKIE}=${value}; Path=/api/connect; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${env.APP_ORIGIN.startsWith("https://") ? "; Secure" : ""}`;

route("GET", "/api/connect/:app/start", async (request, env, params) => {
  await authenticateSession(request, env);
  const { id, client } = chatApp(env, params.app);
  const state = randomToken();
  return new Response(null, {
    status: 302,
    headers: {
      location: chatAuthUrl(id, client, env.APP_ORIGIN, state),
      "set-cookie": chatCookie(env, state, OAUTH_COOKIE_SECONDS),
    },
  });
});

route("GET", "/api/connect/:app/callback", async (request, env, params, url) => {
  await authenticateSession(request, env);
  const { id, client, label } = chatApp(env, params.app);
  const done = { "set-cookie": chatCookie(env, "", 0) };
  const failed = (message: string, status: number) =>
    messagePage(`Couldn't connect ${label}`, message, status, done, {
      href: `/api/connect/${id}/start`,
      label: `Try ${label} again`,
    });
  const state = getCookie(request, CHAT_COOKIE);
  if (!state || url.searchParams.get("state") !== state)
    return failed("This took too long, or was started in another browser. Please start again.", 400);
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.has("error")) return failed(`No ${label} channel was chosen.`, 400);
  let address: string;
  try {
    address = await chatAddress(id, client, env.APP_ORIGIN, code);
  } catch {
    return failed(`${label} did not confirm the channel. Please try again.`, 502);
  }
  const message = "The channel is on its way to Incursion. Close this window to go back.";
  return messagePage(`${label} is connected`, message, 200, done, undefined, `connect-${id}`, address);
});

/** The repositories this person can choose from; null until they connect that account. */
route("GET", "/api/users/me/repositories", async (request, env) => {
  const { user } = await authenticateSession(request, env);
  const names = async (id: string) =>
    JSON.parse((await authStub(env).aiKey(user.id, repositoriesKey(id))) ?? "null") as string[] | null;
  const [github, gitlab] = await Promise.all([names("github"), names("gitlab")]);
  return json({
    github: { available: githubEnabled(env), repositories: github },
    gitlab: { available: gitlabEnabled(env), repositories: gitlab },
  });
});

route("DELETE", "/api/users/me/repositories/:provider", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  await authStub(env).deleteAiKey(user.id, repositoriesKey(params.provider!));
  return new Response(null, { status: 204 });
});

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

// The AI agent, with the person's own key (agent/). For signed-in people only: an API token must not
// spend someone's AI credit. Its code is loaded when used: the AI companies' libraries are large, and
// every other request would wait for them when the Worker starts.

route("GET", "/api/users/me/ai-keys", async (request, env) => {
  const { user } = await authenticateSession(request, env);
  const { KEY_HOLDERS } = await import("./agent/code");
  const hints = new Map((await authStub(env).listAiKeys(user.id)).map(({ provider, hint }) => [provider, hint]));
  return json(
    Object.entries(KEY_HOLDERS).map(([id, { name, keyUrl, models }]) => ({
      id,
      name,
      key_url: keyUrl,
      models,
      hint: hints.get(id) ?? null,
    }))
  );
});

route("PUT", "/api/users/me/ai-keys/:provider", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const [{ isKeyHolder, KEY_HOLDERS }, { providerError }] = await Promise.all([
    import("./agent/code"),
    import("./agent/providers"),
  ]);
  if (!isKeyHolder(params.provider)) throw new HttpError(404, "not_found");
  const { key: given } = await readJson<{ key?: unknown }>(request);
  const key = typeof given === "string" ? given.trim() : "";
  if (!/^[\x21-\x7e]{16,500}$/.test(key))
    throw new HttpError(400, "invalid_key", "That does not look like an API key.");
  if (!(await authStub(env).allowKeyCheck(user.id)))
    throw new HttpError(429, "rate_limited", "Too many tries. Wait an hour, then try again.");
  try {
    await KEY_HOLDERS[params.provider].check(key);
  } catch (error) {
    throw providerError(error, KEY_HOLDERS[params.provider].name) ?? error;
  }
  await authStub(env).setAiKey(user.id, params.provider, key);
  return new Response(null, { status: 204 });
});

route("DELETE", "/api/users/me/ai-keys/:provider", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  await authStub(env).deleteAiKey(user.id, params.provider!);
  return new Response(null, { status: 204 });
});

// Push notifications in the browser this session is in (auth/push.ts)

const PUSH = "/api/users/me/push";

/** publicKey: what the browser subscribes with; null when this server has no push keys. */
route("GET", PUSH, async (request, env) => {
  const { session } = await authenticateSession(request, env);
  const publicKey = vapidKeys(env)?.publicKey ?? null;
  return json({ publicKey, on: publicKey !== null && (await authStub(env).hasPushSubscription(session.id)) });
});

route("PUT", PUSH, async (request, env) => {
  const { session } = await authenticateSession(request, env);
  if (!vapidKeys(env)) throw new HttpError(404, "push_not_configured");
  unwrap(await authStub(env).setPushSubscription(session.id, await readJson<Record<string, unknown>>(request)));
  return new Response(null, { status: 204 });
});

route("DELETE", PUSH, async (request, env) => {
  const { session } = await authenticateSession(request, env);
  await authStub(env).deletePushSubscription(session.id);
  return new Response(null, { status: 204 });
});

/** One turn of a chat, as server-sent events (TAgentEvent). */
route("POST", "/api/workspaces/:slug/agent", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  if (Number(request.headers.get("content-length")) > MAX_CHAT_BYTES)
    throw new HttpError(413, "chat_too_long", "This chat has become too long. Start a new one.");
  const { findModel, PROVIDERS, providerError } = await import("./agent/providers");
  const { runAgent } = await import("./agent/run");
  const body = await readJson<Record<string, unknown>>(request);
  const found = findModel(body.model);
  if (!found) throw new HttpError(400, "unknown_model", "Choose another model.");
  if (!found.model.efforts.includes(body.effort as TEffort)) throw new HttpError(400, "invalid_effort");
  if (!Array.isArray(body.history)) throw new HttpError(400, "history_required");
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const message = text(body.message, 20_000);
  if (!message && body.history.length === 0) throw new HttpError(400, "message_required");
  const key = await authStub(env).aiKey(user.id, found.provider);
  if (!key) throw new HttpError(409, "ai_key_missing", `Add your ${PROVIDERS[found.provider].name} key first.`);

  const agentRequest = {
    provider: found.provider,
    key,
    model: found.model.id,
    effort: body.effort as TEffort,
    slug: normaliseSlug(params.slug),
    history: body.history,
    message,
    project: text(body.project, 200),
    decisions: (body.decisions ?? {}) as Record<string, unknown>,
  };
  const stopped = new AbortController();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TAgentEvent) => {
        if (!stopped.signal.aborted) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      // Only a write shows that the person is gone. Without one, a stopped model thinks on, on their credit.
      const ping = setInterval(() => emit({ type: "ping" }), 3000);
      try {
        await runAgent({ env, user }, agentRequest, emit, stopped.signal);
      } catch (error) {
        const known = providerError(error, PROVIDERS[found.provider].name);
        if (!known && !stopped.signal.aborted) console.error(error);
        emit({
          type: "error",
          code: known?.code ?? "internal_error",
          message: known?.message ?? "Something went wrong on our side. Try again.",
        });
      } finally {
        clearInterval(ping);
      }
      if (!stopped.signal.aborted) controller.close();
    },
    // The person pressed Stop or left the page.
    cancel: () => stopped.abort(),
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform" },
  });
});

// Personal data and name

// One person's own things (quick links, stickies, drafts, recents), stored per key as JSON text.
/** The browser encodes the key (":" arrives as %3A); the path keeps it encoded. */
const dataKey = (key: string) => {
  try {
    return decodeURIComponent(key);
  } catch {
    throw new HttpError(400, "invalid_key");
  }
};

route("GET", "/api/users/me/data/:key", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  return json({ value: await authStub(env).getUserData(user.id, dataKey(params.key!)) });
});

route("PUT", "/api/users/me/data/:key", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { value } = await readJson<{ value?: unknown }>(request);
  if (typeof value !== "string") throw new HttpError(400, "value_required");
  unwrap(await authStub(env).setUserData(user.id, dataKey(params.key!), value));
  return new Response(null, { status: 204 });
});

route("PATCH", "/api/users/me/name", async (request, env) => {
  const { user, session } = await authenticate(request, env);
  const { displayName } = await readJson<{ displayName?: unknown }>(request);
  const result = unwrap(await authStub(env).renameUser(user.id, typeof displayName === "string" ? displayName : ""));
  // The cached session holds the old name; best-effort on this isolate, others clear at the TTL.
  if (session) sessionCache.delete(session.id);
  // Every workspace shows the new name in its member list.
  await Promise.all(
    result.workspaceIds.map((id) => workspaceStub(env, id).renameMember(user.id, result.user.displayName))
  );
  return json({ user: result.user });
});

/**
 * Deletes the signed-in person's account (Settings > Account > Deactivate). Refused while they are
 * the only admin of a workspace, which is named so they can hand it over or delete it first.
 */
route("DELETE", "/api/users/me", async (request, env) => {
  const { user, session } = await authenticateSession(request, env);
  const workspaces = await authStub(env).listWorkspaces(user.id);
  const sole = await Promise.all(workspaces.map((w) => workspaceStub(env, w.id).isSoleAdmin(user.id)));
  const blocking = workspaces.filter((_w, index) => sole[index]).map((w) => w.name);
  if (blocking.length > 0) return json({ error: "sole_admin", workspaces: blocking }, { status: 409 });
  for (const workspace of workspaces)
    // oxlint-disable-next-line no-await-in-loop -- one workspace object at a time
    unwrap(await workspaceStub(env, workspace.id).leave(user.id));
  const prefix = `users/${user.id}/`;
  let cursor: string | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- pagination needs the cursor from the previous page
    const page = await env.FILES.list(cursor ? { prefix, cursor } : { prefix });
    // oxlint-disable-next-line no-await-in-loop
    if (page.objects.length > 0) await env.FILES.delete(page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  await authStub(env).deleteUser(user.id);
  sessionCache.delete(session.id);
  return new Response(null, { status: 204, headers: { "set-cookie": sessionCookie(env.APP_ORIGIN, "", 0) } });
});

// Profile pictures and covers

const IMAGE_KINDS = new Set(["avatar", "cover"]);
const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp)$/;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Stores an image for the signed-in person; it shows once the profile is saved with its address. */
route("PUT", "/api/users/me/images", async (request, env, _params, url) => {
  const { user } = await authenticate(request, env);
  const kind = url.searchParams.get("kind") ?? "";
  if (!IMAGE_KINDS.has(kind)) throw new HttpError(400, "invalid_kind");
  const contentType = request.headers.get("content-type") ?? "";
  if (!IMAGE_TYPES.test(contentType)) throw new HttpError(415, "image_required");
  const size = Number(request.headers.get("content-length"));
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(411, "length_required");
  if (size > MAX_IMAGE_BYTES) throw new HttpError(413, "file_too_large");
  // Refused near R2's free amounts, so storage never bills.
  if (!(await authStub(env).reserveR2Write(size, "upload"))) throw new HttpError(507, "storage_full");
  const path = `${user.id}/${kind}/${crypto.randomUUID()}`;
  await env.FILES.put(`users/${path}`, request.body, { httpMetadata: { contentType } });
  return json({ url: `/api/users/images/${path}` }, { status: 201 });
});

/** Profile images, for anyone signed in (teammates see each other's pictures). */
route("GET", "/api/users/images/:userId/:kind/:file", async (request, env, params) => {
  await authenticate(request, env);
  if (!isId(params.userId) || !IMAGE_KINDS.has(params.kind!) || !isId(params.file))
    throw new HttpError(404, "not_found");
  const file = await env.FILES.get(`users/${params.userId}/${params.kind}/${params.file}`);
  if (!file || !IMAGE_TYPES.test(file.httpMetadata?.contentType ?? "")) throw new HttpError(404, "not_found");
  return new Response(file.body, {
    headers: {
      "content-type": file.httpMetadata!.contentType!,
      // The address changes with every upload, so a long private cache is safe.
      "cache-control": "private, max-age=604800, immutable",
      "x-content-type-options": "nosniff",
    },
  });
});

/** Sets or clears the picture and cover ("" clears); member lists everywhere follow. */
route("PATCH", "/api/users/me/images", async (request, env) => {
  const { user, session } = await authenticate(request, env);
  const body = await readJson<{ avatarUrl?: unknown; coverUrl?: unknown }>(request);
  const images: { avatarUrl?: string; coverUrl?: string } = {};
  if (typeof body.avatarUrl === "string") images.avatarUrl = body.avatarUrl;
  if (typeof body.coverUrl === "string") images.coverUrl = body.coverUrl;
  const result = unwrap(await authStub(env).setUserImages(user.id, images));
  if (session) sessionCache.delete(session.id);
  if (images.avatarUrl !== undefined)
    await Promise.all(
      result.workspaceIds.map((id) => workspaceStub(env, id).setMemberAvatar(user.id, result.user.avatarUrl))
    );
  // Replaced images are no longer shown anywhere.
  const keys = result.replaced.map((old) => `users/${old.slice("/api/users/images/".length)}`);
  if (keys.length > 0) await env.FILES.delete(keys);
  return json({ user: result.user });
});

// Email invitations

const requireWorkspaceAdmin = async (request: Request, env: Env, slug: string) => {
  const { user, session } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, slug);
  const role = await stub.roleFor(user.id);
  if (role === null) throw new HttpError(403, "not_a_member");
  if (role !== 20) throw new HttpError(403, "admin_required");
  return { user, session, workspace, stub };
};

// Workspace labels

route("GET", "/api/workspaces/:slug/labels/everywhere", async (request, env, params) => {
  const { user, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  return json(unwrap(await stub.workspaceLabels(user.id)));
});

route("POST", "/api/workspaces/:slug/labels/everywhere", async (request, env, params) => {
  const { user, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.addLabelEverywhere(user.id, input)));
});

// Insights

route("GET", "/api/workspaces/:slug/insights", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const project = new URL(request.url).searchParams.get("project");
  if (project && !isId(project)) throw new HttpError(404, "not_found");
  return json(unwrap(await stub.insights(user.id, project || null)));
});

// Reviews (workspace/reviews.ts): the connected repositories' pull requests

route("GET", "/api/workspaces/:slug/pull-requests", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.listPullRequests(user.id)));
});

route("GET", "/api/workspaces/:slug/pull-requests/:id", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.id)) throw new HttpError(404, "not_found");
  return json(unwrap(await stub.pullRequest(user.id, params.id)));
});

/** The reader's own account name on a code host: { provider, username }; an empty name removes it. */
route("PUT", "/api/workspaces/:slug/code-username", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.setCodeUsername(user.id, await readJson<Record<string, unknown>>(request)));
  return new Response(null, { status: 204 });
});

// Inbound webhooks

const INBOUND = "/api/workspaces/:slug/projects/:projectId/inbound";

route("GET", INBOUND, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  return json({
    ...unwrap(await stub.inboundHook(user.id, params.projectId)),
    takesEmail: Boolean(env.INBOUND_EMAIL_DOMAIN),
  });
});

route("POST", INBOUND, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const { token } = unwrap(await stub.createInboundHook(user.id, params.projectId));
  const origin = new URL(env.APP_ORIGIN).origin;
  const email = env.INBOUND_EMAIL_DOMAIN && inboundAddress(env.INBOUND_EMAIL_DOMAIN, workspace.id, token);
  return json(
    { url: `${origin}/api/inbound/${workspace.id}/${params.projectId}/${token}`, email: email || null },
    { status: 201 }
  );
});

route("DELETE", INBOUND, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  unwrap(await stub.deleteInboundHook(user.id, params.projectId));
  return new Response(null, { status: 204 });
});

/** The secret address itself: no sign-in, no Origin (called by Zapier, Make, Sentry, forms...). */
route("POST", "/api/inbound/:workspaceId/:projectId/:token", async (request, env, params) => {
  // Addresses made before email had 48 characters; they keep working.
  const isToken = /^(?:[0-9a-f]{28}|[0-9a-f]{48})$/.test(params.token ?? "");
  if (!isId(params.workspaceId) || !isId(params.projectId) || !isToken) {
    throw new HttpError(404, "not_found");
  }
  const input = await readJson<Record<string, unknown>>(request, MAX_HOOK_BYTES);
  if (!(await authStub(env).workspaceExists(params.workspaceId!))) throw new HttpError(404, "not_found");
  const result = unwrap(
    await workspaceStub(env, params.workspaceId!).receiveInbound(params.projectId!, params.token!, input)
  );
  return json(result, { status: 201 });
});

// Work item templates

const TEMPLATES = "/api/workspaces/:slug/projects/:projectId/templates";

route("GET", TEMPLATES, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  return json({ templates: unwrap(await stub.listTemplates(user.id, params.projectId)) });
});

route("POST", TEMPLATES, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveTemplate(user.id, params.projectId, null, input)), { status: 201 });
});

route("PATCH", `${TEMPLATES}/:templateId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveTemplate(user.id, params.projectId, params.templateId ?? "", input)));
});

route("DELETE", `${TEMPLATES}/:templateId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  unwrap(await stub.deleteTemplate(user.id, params.projectId, params.templateId ?? ""));
  return new Response(null, { status: 204 });
});

// Audit log

route("GET", "/api/workspaces/:slug/audit-log", async (request, env, params) => {
  const { user, stub } = await requireProAdmin(request, env, params.slug!, "audit_log");
  const query = new URL(request.url).searchParams;
  const before = Number(query.get("before"));
  const filter = {
    actor: query.get("actor") ?? "",
    entity: query.get("entity") ?? "",
    project: query.get("project") ?? "",
  };
  return json(unwrap(await stub.auditLog(user.id, Number.isInteger(before) && before > 0 ? before : null, filter)));
});

route("GET", "/api/workspaces/:slug/security-events", async (request, env, params) => {
  const { user, stub } = await requireProAdmin(request, env, params.slug!, "audit_log");
  return json(unwrap(await stub.securityEvents(user.id)));
});

// Initiatives and roadmap

const INITIATIVES = "/api/workspaces/:slug/initiatives";

/** Initiatives and every module the caller can see (the roadmap draws both). */
route("GET", INITIATIVES, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.listInitiatives(user.id)));
});

route("POST", INITIATIVES, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveInitiative(user.id, null, input)), { status: 201 });
});

route("PATCH", `${INITIATIVES}/:initiativeId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveInitiative(user.id, params.initiativeId ?? "", input)));
});

route("GET", `${INITIATIVES}/:initiativeId/updates`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ updates: unwrap(await stub.initiativeUpdates(user.id, params.initiativeId ?? "")) });
});

route("POST", `${INITIATIVES}/:initiativeId/updates`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.postInitiativeUpdate(user.id, params.initiativeId ?? "", input)), { status: 201 });
});

route("POST", `${INITIATIVES}/:initiativeId/milestones`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveMilestone(user.id, params.initiativeId ?? "", null, input)), { status: 201 });
});

route("PATCH", `${INITIATIVES}/:initiativeId/milestones/:milestoneId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.saveMilestone(user.id, params.initiativeId ?? "", params.milestoneId ?? "", input)));
});

route("DELETE", `${INITIATIVES}/:initiativeId/milestones/:milestoneId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deleteMilestone(user.id, params.initiativeId ?? "", params.milestoneId ?? ""));
  return new Response(null, { status: 204 });
});

route("DELETE", `${INITIATIVES}/:initiativeId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deleteInitiative(user.id, params.initiativeId ?? ""));
  return new Response(null, { status: 204 });
});

// Customer requests (Incursion Pro; src/customers.ts)

const CUSTOMERS = "/api/workspaces/:slug/customers";

/** The service, for a member of the workspace who may see this work item, if one is named. */
const customersFor = async (request: Request, env: Env, slug: string, itemId?: string) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, slug);
  const role = await stub.roleFor(user.id);
  if (role === null || role < 15) throw new HttpError(403, "member_required");
  if (!env.CUSTOMERS) throw new HttpError(404, "not_found");
  if (itemId !== undefined && !(await stub.visibleItems(user.id, [itemId])).length)
    throw new HttpError(404, "not_found");
  return { user, workspace, stub, customers: env.CUSTOMERS };
};

/** Customers and their requests: every work item the caller can see, or only ?item=. */
route("GET", CUSTOMERS, async (request, env, params, url) => {
  const itemId = url.searchParams.get("item");
  const { user, workspace, stub, customers } = await customersFor(request, env, params.slug!, itemId ?? undefined);
  const found = unwrap(await customers.list(workspace.id, itemId));
  const items = await stub.visibleItems(user.id, [...new Set(found.requests.map((row) => row.work_item_id))]);
  const visible = new Set(items.map((item) => item.id));
  return json({
    customers: found.customers,
    requests: found.requests.filter((row) => visible.has(row.work_item_id)),
    items,
  });
});

route("POST", CUSTOMERS, async (request, env, params) => {
  const { user, workspace, customers } = await customersFor(request, env, params.slug!);
  const input = customerInput(await readJson<Record<string, unknown>>(request));
  return json(unwrap(await customers.save(workspace.id, user.id, null, input)), { status: 201 });
});

route("PUT", `${CUSTOMERS}/license`, async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.CUSTOMERS) throw new HttpError(404, "not_found");
  const { key } = await readJson<{ key?: unknown }>(request);
  unwrap(await env.CUSTOMERS.setLicense(workspace.id, String(key ?? "")));
  return new Response(null, { status: 204 });
});

route("PATCH", `${CUSTOMERS}/:customerId`, async (request, env, params) => {
  const { user, workspace, customers } = await customersFor(request, env, params.slug!);
  const input = customerInput(await readJson<Record<string, unknown>>(request));
  return json(unwrap(await customers.save(workspace.id, user.id, params.customerId!, input)));
});

route("DELETE", `${CUSTOMERS}/:customerId`, async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.CUSTOMERS) throw new HttpError(404, "not_found");
  unwrap(await env.CUSTOMERS.remove(workspace.id, params.customerId!));
  return new Response(null, { status: 204 });
});

/** Records that a customer asked for this work item, with an optional note. */
route("PUT", `${CUSTOMERS}/:customerId/items/:itemId`, async (request, env, params) => {
  const { user, workspace, customers } = await customersFor(request, env, params.slug!, params.itemId!);
  const { note } = await readJson<{ note?: unknown }>(request);
  const text = typeof note === "string" ? note.trim().slice(0, 500) : "";
  unwrap(await customers.link(workspace.id, user.id, params.customerId!, params.itemId!, text));
  return new Response(null, { status: 204 });
});

route("DELETE", `${CUSTOMERS}/:customerId/items/:itemId`, async (request, env, params) => {
  const { workspace, customers } = await customersFor(request, env, params.slug!, params.itemId!);
  unwrap(await customers.unlink(workspace.id, params.customerId!, params.itemId!));
  return new Response(null, { status: 204 });
});

// Single sign-on (OpenID Connect)

/** An admin of a workspace whose plan has this feature. */
const requireProAdmin = async (request: Request, env: Env, slug: string, feature: TProFeature) => {
  const admin = await requireWorkspaceAdmin(request, env, slug);
  await requirePro(env, admin.workspace.id, feature);
  return admin;
};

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

// SCIM 2.0 (user provisioning)

const SCIM_TOKEN = "/api/workspaces/:slug/scim";

route("GET", SCIM_TOKEN, async (request, env, params) => {
  const { workspace } = await requireProAdmin(request, env, params.slug!, "scim");
  return json({ enabled: await authStub(env).hasScimToken(workspace.id) });
});

route("POST", SCIM_TOKEN, async (request, env, params) => {
  const { user, workspace, stub } = await requireProAdmin(request, env, params.slug!, "scim");
  const token = await authStub(env).createScimToken(workspace.id);
  await stub.recordSecurityEvent(user.id, "Made a new SCIM token");
  const origin = new URL(env.APP_ORIGIN).origin;
  return json({ url: `${origin}/api/scim/v2/${workspace.id}`, token }, { status: 201 });
});

route("DELETE", SCIM_TOKEN, async (request, env, params) => {
  const { user, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  await authStub(env).deleteScimToken(workspace.id);
  await stub.recordSecurityEvent(user.id, "Turned SCIM off");
  return new Response(null, { status: 204 });
});

const SCIM_USER = "urn:ietf:params:scim:schemas:core:2.0:User";
const scimJson = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/scim+json" } });
const scimError = (status: number, detail: string) =>
  scimJson({ schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], status: String(status), detail }, status);

const scimUserView = (user: { id: string; email: string; displayName: string }, active: boolean) => ({
  schemas: [SCIM_USER],
  id: user.id,
  userName: user.email,
  displayName: user.displayName,
  name: { formatted: user.displayName },
  emails: [{ value: user.email, primary: true }],
  active,
  meta: { resourceType: "User" },
});

/** The directory's bearer token for this workspace, or a SCIM error response. */
const scimScope = async (request: Request, env: Env, workspaceId: string | undefined) => {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!isId(workspaceId) || !token || !(await authStub(env).checkScimToken(workspaceId!, token))) return null;
  if (!(await hasPro(env, workspaceId!, "scim"))) return null;
  return workspaceStub(env, workspaceId!);
};

const scimNameOf = (input: Record<string, unknown>) => {
  const name = (input.name ?? {}) as Record<string, unknown>;
  return String(
    input.displayName ?? name.formatted ?? [name.givenName, name.familyName].filter(Boolean).join(" ") ?? ""
  );
};

route("GET", "/api/scim/v2/:workspaceId/ServiceProviderConfig", async (request, env, params) => {
  if (!(await scimScope(request, env, params.workspaceId))) return scimError(401, "Invalid token");
  return scimJson({
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer token", description: "Workspace SCIM token" }],
  });
});

route("GET", "/api/scim/v2/:workspaceId/Users", async (request, env, params, url) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const filter = /^userName eq "([^"]+)"$/i.exec(url.searchParams.get("filter") ?? "")?.[1]?.toLowerCase();
  const members = (await stub.scimMembers()).filter((member) => !filter || member.email.toLowerCase() === filter);
  const start = Math.max(1, Number(url.searchParams.get("startIndex")) || 1);
  const count = Math.min(200, Math.max(0, Number(url.searchParams.get("count") ?? 100)));
  const page = members.slice(start - 1, start - 1 + count);
  return scimJson({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: members.length,
    startIndex: start,
    itemsPerPage: page.length,
    Resources: page.map((member) =>
      scimUserView({ id: member.user_id, email: member.email, displayName: member.display_name }, true)
    ),
  });
});

/** An account this workspace's directory may see (workspace-do.ts scimStatus), or null for anyone else's. */
const scimPerson = async (env: Env, stub: ReturnType<typeof workspaceStub>, userId: string | undefined) => {
  const user = await authStub(env).userForScim(userId ?? "");
  const status = user ? await stub.scimStatus(user.id, user.email) : null;
  return user && status ? { user, member: status === "member" } : null;
};

route("GET", "/api/scim/v2/:workspaceId/Users/:userId", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const person = await scimPerson(env, stub, params.userId);
  return person ? scimJson(scimUserView(person.user, person.member)) : scimError(404, "User not found");
});

route("POST", "/api/scim/v2/:workspaceId/Users", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const input = await readJson<Record<string, unknown>>(request);
  const email = normaliseEmail(input.userName ?? (input.emails as { value?: string }[] | undefined)?.[0]?.value);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return scimError(400, "userName must be an email address");
  // Otherwise a directory could add, and later sign out, anyone.
  if (!(await authStub(env).provedDomains(params.workspaceId!)).includes(email.slice(email.lastIndexOf("@") + 1)))
    return scimError(403, "The address must be at a domain this workspace has proved it owns");
  const user = await authStub(env).scimUser(email, scimNameOf(input));
  if (input.active === false) {
    // Logged so the directory can activate them later (scimStatus).
    await stub.recordSecurityEvent("scim", "Added a person, not yet active", user.email);
    return scimJson(scimUserView(user, false), 201);
  }
  const joined = await stub.joinByDomain({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
  });
  if (!joined.ok && joined.code === "already_a_member") return scimError(409, "User already exists");
  await stub.recordSecurityEvent("scim", "Added a person", user.email);
  return scimJson(scimUserView(user, true), 201);
});

/** Activates or deactivates someone (PATCH and PUT both end here). */
const scimSetActive = async (env: Env, stub: ReturnType<typeof workspaceStub>, userId: string, active: boolean) => {
  const person = await scimPerson(env, stub, userId);
  if (!person) return scimError(404, "User not found");
  const { user } = person;
  if (active) {
    await stub.joinByDomain({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    });
    await stub.recordSecurityEvent("scim", "Activated a person", user.email);
  } else {
    const removed = await stub.removeMemberBySystem(user.id);
    if (!removed.ok) return scimError(409, "The workspace's last admin cannot be deactivated");
    // Someone already gone is not this directory's to sign out again.
    if (!person.member) return scimJson(scimUserView(user, false));
    await authStub(env).revokeAllSessions(user.id);
    await stub.recordSecurityEvent("scim", "Deactivated a person and ended their sessions", user.email);
  }
  return scimJson(scimUserView(user, active));
};

route("PATCH", "/api/scim/v2/:workspaceId/Users/:userId", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const input = await readJson<{ Operations?: { op?: string; path?: string; value?: unknown }[] }>(request);
  let active: boolean | undefined;
  for (const operation of input.Operations ?? []) {
    const value = operation.value;
    if (operation.path?.toLowerCase() === "active") active = value === true || value === "true" || value === "True";
    else if (value && typeof value === "object" && "active" in value) {
      const flag = (value as { active: unknown }).active;
      active = flag === true || flag === "true" || flag === "True";
    }
  }
  if (active === undefined) {
    const person = await scimPerson(env, stub, params.userId);
    return person ? scimJson(scimUserView(person.user, person.member)) : scimError(404, "User not found");
  }
  return scimSetActive(env, stub, params.userId ?? "", active);
});

route("PUT", "/api/scim/v2/:workspaceId/Users/:userId", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const input = await readJson<Record<string, unknown>>(request);
  return scimSetActive(env, stub, params.userId ?? "", input.active !== false);
});

route("DELETE", "/api/scim/v2/:workspaceId/Users/:userId", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const response = await scimSetActive(env, stub, params.userId ?? "", false);
  return response.status === 200 ? new Response(null, { status: 204 }) : response;
});

// Approved domains

route("GET", "/api/workspaces/:slug/domains", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  return json({ domains: await authStub(env).workspaceDomains(workspace.id) });
});

route("PUT", "/api/workspaces/:slug/domains", async (request, env, params) => {
  const { user, session, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const { domains } = await readJson<{ domains?: unknown }>(request);
  const saved = unwrap(
    await authStub(env).setWorkspaceDomains(workspace.id, domains, provedEmail(session) ? user.email : null)
  );
  await stub.recordSecurityEvent(user.id, "Changed approved email domains", saved.join(", ") || "none");
  return json({ domains: saved });
});

/** The approved domains with the DNS record that proves each, for single sign-on and SCIM. */
const PROOFS = "/api/workspaces/:slug/domains/proofs";

route("GET", PROOFS, async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  const [domains, proved] = await Promise.all([
    authStub(env).workspaceDomains(workspace.id),
    authStub(env).provedDomains(workspace.id),
  ]);
  return json({
    domains: domains.map((domain) => ({
      domain,
      proved: proved.includes(domain),
      record: domainRecord(workspace.id, domain),
    })),
  });
});

route("POST", `${PROOFS}/:domain`, async (request, env, params) => {
  const { user, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const domain = params.domain!.toLowerCase();
  if (!(await authStub(env).workspaceDomains(workspace.id)).includes(domain))
    throw new HttpError(400, "approved_domain_required");
  if (!(await hasDomainRecord(workspace.id, domain))) throw new HttpError(409, "record_not_found");
  unwrap(await authStub(env).proveDomain(workspace.id, domain));
  await stub.recordSecurityEvent(user.id, "Proved an email domain", domain);
  return new Response(null, { status: 204 });
});

// Access rules (Incursion Pro; src/pro.ts)

const ACCESS = "/api/workspaces/:slug/access-policy";

route("GET", ACCESS, async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.PRO) throw new HttpError(404, "not_found");
  return json({ ...unwrap(await env.PRO.policy(workspace.id)), your_ip: clientIp(request) });
});

route("PUT", ACCESS, async (request, env, params) => {
  const { user, session, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.PRO) throw new HttpError(404, "not_found");
  const { ip_ranges, require_two_factor } = await readJson<Record<string, unknown>>(request);
  if (!Array.isArray(ip_ranges)) throw new HttpError(400, "invalid_range");
  const twoFactor = session?.method === "sso" || (await authStub(env).twoFactorStatus(user.id)).on;
  const saved = unwrap(
    await env.PRO.setPolicy(
      workspace.id,
      { ip_ranges: ip_ranges.map(String), require_two_factor: require_two_factor === true },
      { ip: clientIp(request), twoFactor }
    )
  );
  await authStub(env).setAccessRules(workspace.id, saved.ip_ranges.length > 0 || saved.require_two_factor);
  await stub.recordSecurityEvent(
    user.id,
    "Changed access rules",
    `addresses: ${saved.ip_ranges.join(", ") || "any"}; two-factor ${saved.require_two_factor ? "required" : "optional"}`
  );
  return json({ ...saved, your_ip: clientIp(request) });
});

/** What this workspace's plan includes, so the app shows only that. */
route("GET", "/api/workspaces/:slug/plan", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  if ((await stub.roleFor(user.id)) === null) throw new HttpError(403, "member_required");
  const features = env.PRO ? await env.PRO.features(workspace.id) : [];
  await stub.setProFeatures(features);
  return json({ available: Boolean(env.PRO), features, billing: (await env.PRO?.billing(workspace.id)) ?? null });
});

/** Where an admin buys a plan by card, or manages the one they bought: a page of the payment provider. */
route("POST", "/api/workspaces/:slug/plan/billing", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.PRO) throw new HttpError(404, "not_found");
  const back = `${new URL(env.APP_ORIGIN).origin}/${workspace.slug}/settings/plan/`;
  return json({ url: unwrap(await env.PRO.billingPage(workspace.id, "pro", back)) });
});

/** The payment provider's webhook, handed to the Pro service unread: it checks the signature. */
route("POST", "/api/billing/webhook", async (request, env) => {
  if (!env.PRO) throw new HttpError(404, "not_found");
  if (Number(request.headers.get("content-length") ?? 0) > 262_144) throw new HttpError(413, "too_large");
  unwrap(await env.PRO.billingEvent(await request.text(), request.headers.get("stripe-signature") ?? ""));
  return new Response(null, { status: 204 });
});

/** Roles that hold in every project of the workspace. */
route("GET", "/api/workspaces/:slug/roles", async (request, env, params) => {
  const { user, stub } = await requireProAdmin(request, env, params.slug!, "workspace_roles");
  return json({ roles: unwrap(await stub.proRoles(user.id)) });
});

route("PUT", "/api/workspaces/:slug/roles", async (request, env, params) => {
  const { user, stub } = await requireProAdmin(request, env, params.slug!, "workspace_roles");
  const { roles } = await readJson<{ roles?: unknown }>(request);
  return json({ roles: unwrap(await stub.setProRoles(user.id, roles)) });
});

/** Approval steps: who may move work into a state. */
const APPROVALS = "/api/workspaces/:slug/projects/:projectId/approvals";

route("GET", APPROVALS, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const steps = unwrap(await stub.projectApprovals(user.id, params.projectId!));
  await requirePro(env, workspace.id, "approvals");
  return json({ approvals: steps });
});

route("PUT", `${APPROVALS}/:stateId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const { approvers } = await readJson<{ approvers?: unknown }>(request);
  unwrap(await stub.projectApprovals(user.id, params.projectId!));
  if (!Array.isArray(approvers) || approvers.length) await requirePro(env, workspace.id, "approvals");
  return json({ approvals: unwrap(await stub.setApproval(user.id, params.projectId!, params.stateId!, approvers)) });
});

/** Copies this workspace's access rules to every other workspace the caller is an admin of. */
route("POST", `${ACCESS}/copy`, async (request, env, params) => {
  const { user, session, workspace } = await requireProAdmin(request, env, params.slug!, "central_rules");
  const policy = unwrap(await env.PRO!.policy(workspace.id));
  const twoFactor = session?.method === "sso" || (await authStub(env).twoFactorStatus(user.id)).on;
  const results = await Promise.all(
    (await authStub(env).listWorkspaces(user.id))
      .filter((other) => other.id !== workspace.id)
      .map(async (other) => {
        const stub = workspaceStub(env, other.id);
        if ((await stub.roleFor(user.id)) !== 20) return null;
        // Its own rules must let the caller in before they may change them.
        const allowedIn = await checkAccess(env, request, { user, session }, other.slug).then(
          () => true,
          () => false
        );
        const saved = allowedIn
          ? await env.PRO!.setPolicy(other.id, policy, { ip: clientIp(request), twoFactor })
          : fail(403, "access_refused");
        if (saved.ok) {
          await authStub(env).setAccessRules(other.id, policy.ip_ranges.length > 0 || policy.require_two_factor);
          await stub.recordSecurityEvent(user.id, "Copied access rules from another workspace", workspace.name);
        }
        return { name: other.name, error: saved.ok ? null : saved.code };
      })
  );
  return json({ workspaces: results.filter((one) => one !== null) });
});

/** A sign-in by email link or Google proved the address; a password alone did not. */
const provedEmail = (session: TSession | null) =>
  session?.method === "magic_link" || session?.method === "google" || session?.method === "sso";

route("GET", "/api/users/me/joinable-workspaces", async (request, env) => {
  const { user, session } = await authenticate(request, env);
  return json({ workspaces: await authStub(env).joinableWorkspaces(user.id), emailProved: provedEmail(session) });
});

route("POST", "/api/workspaces/:slug/join", async (request, env, params) => {
  const { user, session } = await authenticateSession(request, env);
  if (!provedEmail(session)) throw new HttpError(403, "email_not_proved");
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  if (!(await authStub(env).canJoinByDomain(user.id, workspace.id))) throw new HttpError(403, "domain_not_approved");
  unwrap(
    await stub.joinByDomain({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    })
  );
  return json({ joined: true, slug: workspace.slug }, { status: 201 });
});

// Ownership transfer

const OWNERSHIP = "/api/workspaces/:slug/ownership";

/** Who owns the workspace, and the transfer waiting to be accepted, if any. */
route("GET", OWNERSHIP, async (request, env, params) => {
  const { user, workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  const auth = authStub(env);
  const listed = (await auth.listWorkspaces(user.id)).find((w) => w.id === workspace.id);
  return json({ ownerId: listed?.ownerId ?? null, pending: await auth.pendingOwnershipTransfer(workspace.id) });
});

/** The owner offers the workspace to another of its admins: { userId }. They accept by email. */
route("POST", OWNERSHIP, async (request, env, params) => {
  const { user, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const { userId } = await readJson<{ userId?: unknown }>(request);
  if (typeof userId !== "string" || (await stub.roleFor(userId)) !== 20) {
    throw new HttpError(400, "new_owner_must_be_admin");
  }
  const result = unwrap(
    await authStub(env).requestOwnershipTransfer({
      workspaceId: workspace.id,
      actorId: user.id,
      toUserId: userId,
      appOrigin: env.APP_ORIGIN,
    })
  );
  return json(result, { status: 201 });
});

route("DELETE", OWNERSHIP, async (request, env, params) => {
  const { user, workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  unwrap(await authStub(env).cancelOwnershipTransfer(workspace.id, user.id));
  return new Response(null, { status: 204 });
});

/** The emailed link's page (public/accept-ownership.html) posts here: { token }. */
route("POST", "/api/ownership/accept", async (request, env) => {
  const { user } = await authenticate(request, env);
  const { token } = await readJson<{ token?: unknown }>(request);
  if (typeof token !== "string" || token.length < 20 || token.length > 100) {
    throw new HttpError(400, "invalid_or_expired_link");
  }
  const accepted = unwrap(await authStub(env).acceptOwnershipTransfer(token, user.id));
  await workspaceStub(env, accepted.workspaceId).setOwner(user.id);
  return json(accepted);
});

/** Invites an address with no account yet; it joins by signing up through the link, or once it is proved. */
route("POST", "/api/workspaces/:slug/invites", async (request, env, params) => {
  const { user, workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  const body = await readJson<{ email?: unknown; role?: unknown }>(request);
  const invitation = unwrap(
    await authStub(env).createInvitation({
      workspace,
      email: normaliseEmail(body.email),
      role: Number(body.role ?? 15),
      invitedBy: user.id,
      appOrigin: env.APP_ORIGIN,
    })
  );
  return json({ invitation }, { status: 201 });
});

route("GET", "/api/workspaces/:slug/invites", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  return json({ invitations: await authStub(env).listInvitations(workspace.id) });
});

route("PATCH", "/api/workspaces/:slug/invites/:id", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  const { role } = await readJson<{ role?: unknown }>(request);
  unwrap(await authStub(env).updateInvitationRole(workspace.id, params.id!, role));
  return new Response(null, { status: 204 });
});

route("DELETE", "/api/workspaces/:slug/invites/:id", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!(await authStub(env).deleteInvitation(workspace.id, params.id!))) throw new HttpError(404, "not_found");
  return new Response(null, { status: 204 });
});

// Description history

// A work item's earlier descriptions (workspace-do.ts descriptionVersions), for anyone who may see it.
route("GET", "/api/workspaces/:slug/work-items/:itemId/description-versions", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.itemId)) throw new HttpError(404, "not_found");
  return json({ versions: unwrap(await stub.descriptionVersions(user.id, params.itemId)) });
});

route(
  "GET",
  "/api/workspaces/:slug/work-items/:itemId/description-versions/:versionId",
  async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    if (!isId(params.itemId) || !isId(params.versionId)) throw new HttpError(404, "not_found");
    return json({ version: unwrap(await stub.descriptionVersion(user.id, params.itemId, params.versionId)) });
  }
);

// Publishing

// Project > Publish (project or workspace admins): settings in the shape the screens read, and the public,
// read-only page at /spaces/issues/<anchor> (public-board.ts).
const PUBLISH = "/api/workspaces/:slug/projects/:projectId/publish";

route("GET", PUBLISH, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  return json({ publish: unwrap(await stub.publishSettings(user.id, params.projectId)) });
});

route("POST", PUBLISH, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const input = await readJson<Record<string, unknown>>(request);
  return json({ publish: unwrap(await stub.publishProject(user.id, params.projectId, input)) }, { status: 201 });
});

/** Project settings > Email me a full export: built now, emailed as a link that works 7 days. */
route("POST", "/api/workspaces/:slug/projects/:projectId/export", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  return json(unwrap(await stub.exportProject(user.id, params.projectId)), { status: 202 });
});

/** The emailed link: the export as a .json download, for EXPORT_DAYS after it was made. */
route("GET", "/api/exports/:workspaceId/:token", async (_request, env, params) => {
  if (!isId(params.workspaceId) || !ANCHOR.test(params.token ?? "")) return notFoundPage();
  const object = await env.FILES.get(exportKey(params.workspaceId!, params.token!));
  if (!object || Date.now() - object.uploaded.getTime() > EXPORT_DAYS * 24 * 60 * 60 * 1000) return notFoundPage();
  return new Response(object.body, {
    encodeBody: "manual",
    headers: {
      "content-type": "application/json",
      "content-encoding": "gzip",
      "content-disposition": `attachment; filename="project-export-${object.uploaded.toISOString().slice(0, 10)}.json"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
});

route("PATCH", PUBLISH, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const input = await readJson<Record<string, unknown>>(request);
  return json({ publish: unwrap(await stub.updatePublish(user.id, params.projectId, input)) });
});

route("DELETE", PUBLISH, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const { anchor } = unwrap(await stub.unpublishProject(user.id, params.projectId));
  // The page is cached for a minute; drop it now so the address stops working at once.
  await forgetPublicPages(env, anchor);
  return new Response(null, { status: 204 });
});

const notFoundPage = () =>
  new Response("This page is not published.", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" },
  });

const ANCHOR = /^[0-9a-f]{32}$/;

/** A public page from the edge cache, or made and cached for a minute. */
const cachedPage = async (request: Request, make: () => Promise<string | null>, cache = true) => {
  const cached = cache ? await caches.default.match(request) : undefined;
  if (cached) return cached;
  const html = await make();
  if (html === null) return notFoundPage();
  const response = new Response(html, { headers: PUBLIC_PAGE_HEADERS });
  if (cache) await caches.default.put(request, response.clone());
  return response;
};

/**
 * Drops a project's cached public pages (after a like or an unpublish) and Discover's.
 * ponytail: searched or sorted Discover pages (?q=, ?sort=) stay up to their minute; purge by tag if that matters.
 */
const forgetPublicPages = async (env: Env, anchor: string) => {
  const origin = new URL(env.APP_ORIGIN).origin;
  const page = `${origin}/spaces/issues/${anchor}`;
  await Promise.all([page, `${page}/`, `${origin}/spaces/discover`].map((url) => caches.default.delete(url)));
};

const boardOf = async (env: Env, anchor: string) => {
  const workspaceId = await authStub(env).resolveAnchor(anchor);
  return workspaceId ? { workspaceId, board: await workspaceStub(env, workspaceId).publicBoard(anchor) } : null;
};

/** A published project's public page: no sign-in. Cached for a minute at the edge. */
route("GET", "/spaces/issues/:anchor{/}?", async (request, env, params) => {
  if (!ANCHOR.test(params.anchor ?? "")) return notFoundPage();
  // A page right after a like or a message ("?notice=") shows fresh counts, so it is not cached.
  const notice = new URL(request.url).searchParams.get("notice") ?? "";
  return cachedPage(
    request,
    async () => {
      const found = await boardOf(env, params.anchor!);
      return found?.board ? renderBoard(found.board, await authStub(env).likesOf(params.anchor!), notice) : null;
    },
    notice === ""
  );
});

/** One work item of a published project: /spaces/issues/<anchor>/LCH-12. */
route("GET", "/spaces/issues/:anchor/:key", async (request, env, params) => {
  const sequence = Number(/^[A-Za-z0-9]+-(\d+)$/.exec(params.key ?? "")?.[1]);
  if (!ANCHOR.test(params.anchor ?? "") || !Number.isInteger(sequence)) return notFoundPage();
  return cachedPage(request, async () => {
    const workspaceId = await authStub(env).resolveAnchor(params.anchor!);
    const item = workspaceId ? await workspaceStub(env, workspaceId).publicItem(params.anchor!, sequence) : null;
    return item ? renderItem(item) : null;
  });
});

/** Discover: the published projects their admins listed (?q= search, ?sort=liked|active|new). */
route("GET", "/spaces/discover{/}?", async (request, env) =>
  cachedPage(request, async () => {
    const url = new URL(request.url);
    const search = (url.searchParams.get("q") ?? "").slice(0, 100);
    const sort = url.searchParams.get("sort") ?? "";
    return renderDiscover(await authStub(env).listDirectory({ search, sort }), search, sort);
  })
);

/** A form posted from our own public page; anything else is refused. */
const fromOurPage = (request: Request, env: Env) => request.headers.get("origin") === new URL(env.APP_ORIGIN).origin;

const backTo = (env: Env, anchor: string, notice: string) =>
  Response.redirect(`${new URL(env.APP_ORIGIN).origin}/spaces/issues/${anchor}?notice=${notice}`, 303);

/** The like button: signed-in people like a public project, or take the like back. */
route("POST", "/spaces/like/:anchor", async (request, env, params) => {
  if (!ANCHOR.test(params.anchor ?? "") || !fromOurPage(request, env)) return notFoundPage();
  let userId: string;
  try {
    userId = (await authenticate(request, env)).user.id;
  } catch {
    // Not signed in: sign in, then come back to the page.
    const origin = new URL(env.APP_ORIGIN).origin;
    return Response.redirect(`${origin}/?next_path=${encodeURIComponent(`/spaces/issues/${params.anchor}`)}`, 303);
  }
  const result = unwrap(await authStub(env).toggleLike(params.anchor!, userId));
  await forgetPublicPages(env, params.anchor!);
  return backTo(env, params.anchor!, result.liked ? "liked" : "unliked");
});

/** The contact form: a visitor's message, emailed to the project's admins. */
route("POST", "/spaces/contact/:anchor", async (request, env, params) => {
  if (!ANCHOR.test(params.anchor ?? "") || !fromOurPage(request, env)) return notFoundPage();
  const form = await new Response(await readBody(request, MAX_CONTACT_BYTES), { headers: request.headers })
    .formData()
    .catch(() => new FormData());
  // The hidden field only bots fill in: pretend it worked.
  if (String(form.get("website") ?? "") !== "") return backTo(env, params.anchor!, "sent");
  const fromEmail = String(form.get("email") ?? "")
    .trim()
    .slice(0, 254);
  const message = String(form.get("message") ?? "")
    .trim()
    .slice(0, 4000);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail) || message.length === 0) {
    return backTo(env, params.anchor!, "invalid");
  }
  const workspaceId = await authStub(env).resolveAnchor(params.anchor!);
  const target = workspaceId ? await workspaceStub(env, workspaceId).contactTarget(params.anchor!) : null;
  if (!target) return notFoundPage();
  const result = await authStub(env).sendContact({
    projectName: target.projectName,
    to: target.to,
    fromName: String(form.get("name") ?? "")
      .trim()
      .slice(0, 100),
    fromEmail,
    message,
    clientIp: clientIp(request),
  });
  if (!result.ok) return backTo(env, params.anchor!, result.code === "too_many_requests" ? "limit" : "failed");
  return backTo(env, params.anchor!, "sent");
});

/** Instance admins feature a listed project at the top of Discover: { featured }. */
route("POST", "/api/admin/discover/:anchor", async (request, env, params) => {
  const user = await requireInstanceAdmin(request, env);
  const { featured } = await readJson<{ featured?: unknown }>(request);
  unwrap(await authStub(env).setFeatured(user.id, params.anchor ?? "", featured === true));
  await forgetPublicPages(env, params.anchor ?? "");
  return new Response(null, { status: 204 });
});

// Webhooks

// Settings > Webhooks (workspace/webhooks.ts), workspace admins only.
route("GET", "/api/workspaces/:slug/webhooks", async (request, env, params) => {
  const { stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  return json({ webhooks: await stub.listWebhooks() });
});

route("POST", "/api/workspaces/:slug/webhooks", async (request, env, params) => {
  const { user, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const webhook = unwrap(await stub.createWebhook(user.id, await readJson<Record<string, unknown>>(request)));
  return json({ webhook }, { status: 201 });
});

route("PATCH", "/api/workspaces/:slug/webhooks/:id", async (request, env, params) => {
  const { stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!isId(params.id)) throw new HttpError(404, "not_found");
  return json({
    webhook: unwrap(await stub.updateWebhook(params.id, await readJson<Record<string, unknown>>(request))),
  });
});

route("DELETE", "/api/workspaces/:slug/webhooks/:id", async (request, env, params) => {
  const { stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!isId(params.id) || !(await stub.deleteWebhook(params.id))) throw new HttpError(404, "not_found");
  return new Response(null, { status: 204 });
});

route("POST", "/api/workspaces/:slug/webhooks/:id/regenerate", async (request, env, params) => {
  const { stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!isId(params.id)) throw new HttpError(404, "not_found");
  return json({ webhook: unwrap(await stub.regenerateWebhookSecret(params.id)) });
});

// Workspaces

const RESERVED_SLUGS = new Set(["api", "spaces", "collaboration"]);

route("GET", "/api/workspaces", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ workspaces: await authStub(env).listWorkspaces(user.id) });
});

const asMember = ({ id, email, displayName, avatarUrl }: TUser) => ({ id, email, displayName, avatarUrl });

/** Registers a workspace and opens its object, or leaves nothing behind. */
const openWorkspace = async (env: Env, owner: TUser, slug: string, name: string) => {
  const auth = authStub(env);
  const workspace = unwrap(await auth.registerWorkspace({ slug, name, ownerId: owner.id }));
  try {
    unwrap(await workspaceStub(env, workspace.id).init({ workspace, owner: asMember(owner) }));
  } catch (error) {
    await auth.unregisterWorkspace(workspace.id);
    throw error;
  }
  return workspace;
};

/**
 * Provisioning (docs/operations.md): a server you run makes a workspace for someone, and gets a token
 * for it. The token belongs to a new service account that is in this workspace only, never to the
 * owner, whose own token would open every workspace they have.
 */
route("POST", "/api/provision/workspaces", async (request, env) => {
  if (!isProvisioner(request, env)) throw new HttpError(403, "invalid_provisioning_key");
  const body = await readJson<{
    name?: unknown;
    owner?: { email?: unknown; displayName?: unknown };
    service?: unknown;
  }>(request);
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) throw new HttpError(400, "name_required");
  const service = typeof body.service === "string" ? body.service.trim().slice(0, 64) : "";
  if (!service) throw new HttpError(400, "service_required");
  const auth = authStub(env);
  const owner = unwrap(
    await auth.provisionUser({
      email: normaliseEmail(body.owner?.email),
      displayName: String(body.owner?.displayName ?? ""),
    })
  );
  // Always a random ending: names are not unique, and a guessable address would show who uses this.
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  const slug = normaliseSlug([base, crypto.randomUUID().slice(0, 8)].filter(Boolean).join("-").replace(/-{2,}/g, "-"));
  const workspace = await openWorkspace(env, owner, slug, name);
  const stub = workspaceStub(env, workspace.id);
  try {
    // .invalid can never receive mail (RFC 2606), so nobody can sign in as the service account.
    const bot = unwrap(
      await auth.provisionUser({ email: `service-${crypto.randomUUID()}@service.invalid`, displayName: service })
    );
    unwrap(await stub.addMember(owner.id, asMember(bot), 20));
    const { token } = unwrap(
      await auth.createApiToken(bot.id, { label: service, description: "Made by provisioning", expiresAt: null })
    );
    return json({ workspace, owner: { id: owner.id }, token }, { status: 201 });
  } catch (error) {
    await stub.deleteWorkspace(owner.id);
    throw error;
  }
});

route("POST", "/api/workspaces", async (request, env) => {
  const { user } = await authenticate(request, env);
  const auth = authStub(env);
  // Instance settings can keep workspace creation to instance admins (a guardrail, not a limit).
  if (!user.isInstanceAdmin && (await auth.instanceSettings()).workspaceCreation === "admins")
    throw new HttpError(403, "workspace_creation_admins_only");
  const body = await readJson<{ slug?: unknown; name?: unknown; mode?: unknown }>(request);
  const slug = normaliseSlug(body.slug);
  // Addresses the server itself answers can never be workspace names.
  if (RESERVED_SLUGS.has(slug)) throw new HttpError(400, "slug_reserved");
  // The answer to "does your team work in sprints?" at creation (optional).
  if (body.mode !== undefined && !WORKSPACE_MODES.includes(body.mode as TWorkspaceMode))
    throw new HttpError(400, "invalid_mode");
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : slug;
  const workspace = await openWorkspace(env, user, slug, name);
  const mode = (body.mode as TWorkspaceMode | undefined) ?? "combined";
  if (body.mode !== undefined) await auth.setWorkspaceMode(workspace.id, mode);
  return json({ workspace: { ...workspace, mode, role: 20 } }, { status: 201 });
});

route("GET", "/api/workspaces/:slug", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.info(user.id)));
});

/** Settings > General (admins): { name?, logoUrl?, mode? }; the logo must be this workspace's own upload. */
route("PATCH", "/api/workspaces/:slug", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const role = await stub.roleFor(user.id);
  if (role === null) throw new HttpError(403, "not_a_member");
  if (role !== 20) throw new HttpError(403, "admin_required");
  const body = await readJson<{ name?: unknown; logoUrl?: unknown; mode?: unknown }>(request);
  if (body.mode !== undefined && !WORKSPACE_MODES.includes(body.mode as TWorkspaceMode))
    throw new HttpError(400, "invalid_mode");
  const updated = typeof body.name === "string" ? unwrap(await stub.renameWorkspace(user.id, body.name)) : workspace;
  if (typeof body.logoUrl === "string") {
    const own = `/api/assets/v2/workspaces/${workspace.slug}/`;
    if (
      body.logoUrl !== "" &&
      !(body.logoUrl.startsWith(own) && body.logoUrl.length < 400 && !body.logoUrl.includes(".."))
    )
      throw new HttpError(400, "invalid_logo");
    await authStub(env).setWorkspaceLogo(workspace.id, body.logoUrl);
  }
  if (body.mode !== undefined) await authStub(env).setWorkspaceMode(workspace.id, body.mode as TWorkspaceMode);
  const listed = (await authStub(env).listWorkspaces(user.id)).find((w) => w.id === workspace.id);
  return json({
    workspace: { ...updated, logoUrl: listed?.logoUrl ?? "", mode: listed?.mode ?? "combined", role: 20 },
  });
});

/** Deletes the workspace and everything in it (workspace-do.ts deleteWorkspace). */
route("DELETE", "/api/workspaces/:slug", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deleteWorkspace(user.id));
  await env.CUSTOMERS?.forget(workspace.id);
  return new Response(null, { status: 204 });
});

route("GET", "/api/workspaces/:slug/members", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ members: unwrap(await stub.listMembers(user.id)) });
});

route("POST", "/api/workspaces/:slug/members", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ email?: unknown; role?: unknown; displayName?: unknown }>(request);
  // Check the actor before looking the address up, so non-admins cannot probe for accounts.
  const actorRole = await stub.roleFor(user.id);
  if (actorRole === null) throw new HttpError(403, "not_a_member");
  if (actorRole !== 20) throw new HttpError(403, "admin_required");
  const email = normaliseEmail(body.email);
  // Existing accounts only (others are invited by email), unless a trusted server vouches for the address.
  const invitee = isProvisioner(request, env)
    ? unwrap(await authStub(env).provisionUser({ email, displayName: String(body.displayName ?? "") }))
    : await authStub(env).findUserByEmail(email);
  if (!invitee) throw new HttpError(404, "user_not_found");
  const member = unwrap(await stub.addMember(user.id, asMember(invitee), body.role));
  // An invitation still waiting would let them back in after being removed.
  await authStub(env).deleteInvitation(workspace.id, email);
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

/**
 * Counts a workspace upload, or refuses it: past the workspace's cap (instance settings), or
 * near R2's free amounts so storage never bills.
 */
const reserveUpload = async (env: Env, workspaceId: string, size: number) => {
  const refused = await authStub(env).reserveUpload(workspaceId, size);
  if (refused) throw new HttpError(507, refused);
};

route("POST", "/api/workspaces/:slug/files/upload-url", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const workspace = unwrap(await stub.checkUpload(user.id));
  const body = await readJson<{ fileName?: unknown; contentType?: unknown; size?: unknown }>(request);
  // An invalid size is refused by presignUpload; a valid one counts once the link is handed out.
  const size = Number(body.size);
  if (Number.isInteger(size) && size > 0 && size <= MAX_UPLOAD_BYTES) await reserveUpload(env, workspace.id, size);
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
  const key = url.searchParams.get("key") ?? "";
  unwrap(await stub.canOpenFile(user.id, key));
  return json(await presignDownload(env, { workspaceId: workspace.id, key }));
});

// Uploads a file through the app's own origin, so the storage bucket needs no CORS rule. The
// server chooses the key, under this workspace's prefix; the client keeps it on the record.
route("PUT", "/api/workspaces/:slug/files/upload", async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const workspace = unwrap(await stub.checkUpload(user.id));
  const size = Number(request.headers.get("content-length"));
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(411, "length_required");
  if (size > MAX_UPLOAD_BYTES) throw new HttpError(413, "file_too_large");
  await reserveUpload(env, workspace.id, size);
  const contentType = request.headers.get("content-type") ?? "";
  // Images inside documents (kind=editor) live in their own folder, which the daily orphan
  // clean-up leaves alone: unlike attachments, nothing records them as rows.
  const folder = url.searchParams.get("kind") === "editor" ? EDITOR_FOLDER : "";
  const key = `${workspacePrefix(workspace.id)}${folder}${crypto.randomUUID()}/${safeFileName(url.searchParams.get("name"))}`;
  await env.FILES.put(key, request.body, {
    httpMetadata: { contentType: /^[\w.+-]+\/[\w.+-]+$/.test(contentType) ? contentType : "application/octet-stream" },
  });
  return json({ key, size }, { status: 201 });
});

// Opens a workspace file (an attachment link): checks membership, then streams it. The address
// stays the same, so it can be stored on the record.
route("GET", "/api/workspaces/:slug/files/open", async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const key = url.searchParams.get("key") ?? "";
  if (!key.startsWith(workspacePrefix(workspace.id)) || key.includes("..")) throw new HttpError(404, "not_found");
  unwrap(await stub.canOpenFile(user.id, key));
  const file = await env.FILES.get(key);
  if (!file) throw new HttpError(404, "not_found");
  const name = key.split("/").at(-1) ?? "file";
  return new Response(file.body, {
    headers: {
      "content-type": file.httpMetadata?.contentType ?? "application/octet-stream",
      // Shown in the browser only for types that cannot run script; everything else downloads.
      "content-disposition": `${/^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain)$/.test(file.httpMetadata?.contentType ?? "") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
});

// Images inside documents, at the addresses the editor uses. The asset id is the file's key
// (base64url); after the usual checks this redirects to the file route above.
for (const path of [
  "/api/assets/v2/workspaces/:slug/:assetId{/}?",
  "/api/assets/v2/workspaces/:slug/download/:assetId{/}?",
  "/api/assets/v2/workspaces/:slug/projects/:projectId/:assetId{/}?",
  "/api/assets/v2/workspaces/:slug/projects/:projectId/download/:assetId{/}?",
]) {
  route("GET", path, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { workspace, stub } = await resolveWorkspace(env, params.slug!);
    unwrap(await stub.info(user.id));
    const key = editorAssetKey(params.assetId!);
    if (!key?.startsWith(`${workspacePrefix(workspace.id)}${EDITOR_FOLDER}`)) throw new HttpError(404, "not_found");
    const target = `/api/workspaces/${encodeURIComponent(params.slug!)}/files/open?key=${encodeURIComponent(key)}`;
    return new Response(null, { status: 302, headers: { location: target } });
  });
}

// A doc's document: the Yjs state as raw bytes (empty when never saved). Read access follows the
// doc's visibility; x-can-edit says whether a save would be accepted.
route("GET", "/api/workspaces/:slug/pages/:pageId/content", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const { state, canEdit } = unwrap(await stub.pageContent(user.id, params.pageId!));
  return new Response(state ?? new Uint8Array(), {
    headers: { "content-type": "application/octet-stream", "x-can-edit": canEdit ? "1" : "0" },
  });
});

// Saves a doc when the live socket is not connected: a Yjs update (base64) merged into the stored
// document, and the editor's html as the synced preview. The editor sends exactly this shape.
route("PUT", "/api/workspaces/:slug/pages/:pageId/content", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (Number(request.headers.get("content-length")) > MAX_PAGE_SAVE_BYTES) throw new HttpError(413, "page_too_large");
  const body = await readJson<{ description_binary?: unknown; description_html?: unknown }>(request);
  if (typeof body.description_binary !== "string" || typeof body.description_html !== "string") {
    throw new HttpError(400, "invalid_document");
  }
  let update: Uint8Array;
  try {
    update = Uint8Array.from(atob(body.description_binary), (c) => c.charCodeAt(0));
  } catch {
    throw new HttpError(400, "invalid_document");
  }
  unwrap(await stub.savePageContent(user.id, params.pageId!, update, body.description_html));
  return json({ ok: true });
});

route("GET", "/api/workspaces/:slug/projects/:projectId/automation-runs", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const runs = unwrap(await stub.automationRuns(user.id, params.projectId!));
  return json(runs);
});

const PAGE = "/api/workspaces/:slug/pages/:pageId";

for (const prefix of ["/api/workspaces/:slug/projects/:projectId/pages/:pageId", PAGE]) {
  route("GET", `${prefix}/versions`, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    const versions = unwrap(await stub.pageVersions(user.id, params.pageId!));
    return json(versions);
  });

  route("GET", `${prefix}/versions/:versionId`, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    const version = unwrap(await stub.pageVersion(user.id, params.pageId!, params.versionId!));
    return json(version);
  });

  route("POST", `${prefix}/versions/:versionId/restore`, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    unwrap(await stub.restorePageVersion(user.id, params.pageId!, params.versionId!));
    return json({ ok: true });
  });
}

route("GET", `${PAGE}/extras`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.pageExtras(user.id, params.pageId!)));
});

route("POST", `${PAGE}/views`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.recordPageView(user.id, params.pageId!));
  return json({ ok: true });
});

route("PUT", `${PAGE}/follow`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ following?: unknown }>(request);
  unwrap(await stub.setPageFollow(user.id, params.pageId!, body.following === true));
  return json({ ok: true });
});

route("GET", "/api/workspaces/:slug/followed-pages", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ page_ids: unwrap(await stub.followedPages(user.id)) });
});

route("GET", "/api/workspaces/:slug/viewed-pages", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ views: unwrap(await stub.viewedPages(user.id)) });
});

route("POST", `${PAGE}/comments`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.addPageComment(user.id, params.pageId!, input)), { status: 201 });
});

route("DELETE", `${PAGE}/comments/:commentId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deletePageComment(user.id, params.pageId!, params.commentId ?? ""));
  return new Response(null, { status: 204 });
});

route("PUT", `${PAGE}/publish`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ published?: unknown }>(request);
  return json(unwrap(await stub.setPagePublished(user.id, params.pageId!, body.published === true)));
});

/**
 * A published doc, readable without signing in. Not cached: taking a doc down, or making it
 * private, must hide it at once. ponytail: a DO call per view; cache with a purge if traffic grows.
 */
route("GET", "/spaces/pages/:slug/:anchor", async (_request, env, params) => {
  if (!PAGE_ANCHOR.test(params.anchor ?? "")) return notFoundPage();
  const workspace = await authStub(env).resolveWorkspace(normaliseSlug(params.slug ?? ""));
  if (!workspace) return notFoundPage();
  const doc = await workspaceStub(env, workspace.id).publishedPage(params.anchor!);
  return doc ? new Response(renderDoc(doc.name, doc.html), { headers: PUBLIC_PAGE_HEADERS }) : notFoundPage();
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
  const upgrade = await socketRequest(request, env, "/ws");
  const { stub } = await resolveWorkspace(env, params.slug!);
  return stub.fetch(upgrade);
});

// REST API (v1)

/**
 * The row a REST v1 update or delete names, refused (404) unless it is in the path's project and,
 * for a comment, on the path's work item. The sync engine then checks the caller's role on it.
 */
const restRowId = async (
  stub: ReturnType<typeof workspaceStub>,
  actorId: string,
  entity: "comment" | "label" | "cycle" | "module",
  params: Record<string, string>,
  entityId: string | undefined
) => {
  const pid = await stub.resolveProjectId(actorId, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  let itemId: string | undefined;
  if (entity === "comment") {
    itemId = (await stub.resolveWorkItemId(pid, params.workItemId!)) ?? undefined;
    if (!itemId) throw new HttpError(404, "work_item_not_found");
  }
  if (!entityId || !(await stub.restRowIn(entity, entityId, pid, itemId))) throw new HttpError(404, "not_found");
  return entityId;
};

// Workspaces and auth info
route("GET", "/api/v1/workspaces{/}?", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ workspaces: await authStub(env).listWorkspaces(user.id) });
});

route("GET", "/api/v1/workspaces/:slug{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.info(user.id)));
});

route("GET", "/api/v1/workspaces/:slug/members{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ members: unwrap(await stub.listMembers(user.id)) });
});

route("GET", "/api/v1/users/me{/}?", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ user });
});

// Projects
route("GET", "/api/v1/workspaces/:slug/projects{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListProjects(user.id)));
});

route("POST", "/api/v1/workspaces/:slug/projects{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = {
    name: body.name,
    identifier: body.identifier,
    description: body.description ?? "",
    network: body.network ?? 2,
  };
  return json(unwrap(await stub.restSubmitOp(user.id, "project", "create", id, fields)), { status: 201 });
});

route("GET", "/api/v1/workspaces/:slug/projects/:projectId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restGetProject(user.id, params.projectId!)));
});

route("PATCH", "/api/v1/workspaces/:slug/projects/:projectId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.restSubmitOp(user.id, "project", "update", pid, body)));
});

route("DELETE", "/api/v1/workspaces/:slug/projects/:projectId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  return json(unwrap(await stub.restSubmitOp(user.id, "project", "delete", pid, {})));
});

route("GET", "/api/v1/workspaces/:slug/projects/:projectId/members{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListProjectMembers(user.id, params.projectId!)));
});

/** Adds a workspace member to the project (project admins): { user_id, role }. */
route("POST", "/api/v1/workspaces/:slug/projects/:projectId/members{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const projectId = await stub.resolveProjectId(user.id, params.projectId!);
  if (!projectId) throw new HttpError(404, "project_not_found");
  const { user_id, role } = await readJson<{ user_id?: unknown; role?: unknown }>(request);
  const fields = { project_id: projectId, user_id, role: role ?? 15 };
  return json(unwrap(await stub.restSubmitOp(user.id, "project_member", "create", crypto.randomUUID(), fields)), {
    status: 201,
  });
});

// Work items / Issues (supports both /work-items and /issues)
for (const itemSegment of ["work-items", "issues"]) {
  route("GET", `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}{/}?`, async (request, env, params, url) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    const filters = Object.fromEntries(url.searchParams.entries());
    return json(unwrap(await stub.restListWorkItems(user.id, params.projectId!, filters)));
  });

  route("POST", `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}{/}?`, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    const pid = await stub.resolveProjectId(user.id, params.projectId!);
    if (!pid) throw new HttpError(404, "project_not_found");
    const body = await readJson<Record<string, unknown>>(request);
    const id = crypto.randomUUID();
    const fields = normalizeWorkItemFields(body, pid);
    return json(unwrap(await stub.restSubmitOp(user.id, "work_item", "create", id, fields)), { status: 201 });
  });

  route(
    "GET",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      return json(unwrap(await stub.restGetWorkItem(user.id, params.projectId!, params.workItemId!)));
    }
  );

  route(
    "PATCH",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      const pid = await stub.resolveProjectId(user.id, params.projectId!);
      if (!pid) throw new HttpError(404, "project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, params.workItemId!);
      if (!itemId) throw new HttpError(404, "work_item_not_found");
      const body = await readJson<Record<string, unknown>>(request);
      const fields = normalizeWorkItemFields(body, pid);
      delete fields.project_id;
      return json(unwrap(await stub.restSubmitOp(user.id, "work_item", "update", itemId, fields)));
    }
  );

  route(
    "DELETE",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      const pid = await stub.resolveProjectId(user.id, params.projectId!);
      if (!pid) throw new HttpError(404, "project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, params.workItemId!);
      if (!itemId) throw new HttpError(404, "work_item_not_found");
      return json(unwrap(await stub.restSubmitOp(user.id, "work_item", "delete", itemId, {})));
    }
  );

  // Comments
  route(
    "GET",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId/comments{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      return json(unwrap(await stub.restListComments(user.id, params.projectId!, params.workItemId!)));
    }
  );

  route(
    "POST",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId/comments{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      const pid = await stub.resolveProjectId(user.id, params.projectId!);
      if (!pid) throw new HttpError(404, "project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, params.workItemId!);
      if (!itemId) throw new HttpError(404, "work_item_not_found");
      const body = await readJson<Record<string, unknown>>(request);
      const id = crypto.randomUUID();
      const fields = normalizeCommentFields(body, itemId);
      return json(unwrap(await stub.restSubmitOp(user.id, "comment", "create", id, fields)), { status: 201 });
    }
  );

  route(
    "PATCH",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId/comments/:commentId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      const body = await readJson<Record<string, unknown>>(request);
      const fields = normalizeCommentFields(body, "");
      delete fields.work_item_id;
      return json(
        unwrap(
          await stub.restSubmitOp(
            user.id,
            "comment",
            "update",
            await restRowId(stub, user.id, "comment", params, params.commentId),
            fields
          )
        )
      );
    }
  );

  route(
    "DELETE",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId/comments/:commentId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      return json(
        unwrap(
          await stub.restSubmitOp(
            user.id,
            "comment",
            "delete",
            await restRowId(stub, user.id, "comment", params, params.commentId),
            {}
          )
        )
      );
    }
  );
}

route("GET", "/api/v1/workspaces/:slug/projects/:projectId/states{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListStates(user.id, params.projectId!)));
});

route("POST", "/api/v1/workspaces/:slug/projects/:projectId/states{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = { project_id: pid, ...body };
  return json(unwrap(await stub.restSubmitOp(user.id, "state", "create", id, fields)), { status: 201 });
});

// Labels
route("GET", "/api/v1/workspaces/:slug/projects/:projectId/labels{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListLabels(user.id, params.projectId!)));
});

route("POST", "/api/v1/workspaces/:slug/projects/:projectId/labels{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = { project_id: pid, name: body.name, color: body.color };
  return json(unwrap(await stub.restSubmitOp(user.id, "label", "create", id, fields)), { status: 201 });
});

route("PATCH", "/api/v1/workspaces/:slug/projects/:projectId/labels/:labelId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<Record<string, unknown>>(request);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "label",
        "update",
        await restRowId(stub, user.id, "label", params, params.labelId),
        body
      )
    )
  );
});

route("DELETE", "/api/v1/workspaces/:slug/projects/:projectId/labels/:labelId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "label",
        "delete",
        await restRowId(stub, user.id, "label", params, params.labelId),
        {}
      )
    )
  );
});

// Cycles
route("GET", "/api/v1/workspaces/:slug/projects/:projectId/cycles{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListCycles(user.id, params.projectId!)));
});

route("POST", "/api/v1/workspaces/:slug/projects/:projectId/cycles{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = { project_id: pid, ...body };
  return json(unwrap(await stub.restSubmitOp(user.id, "cycle", "create", id, fields)), { status: 201 });
});

route("PATCH", "/api/v1/workspaces/:slug/projects/:projectId/cycles/:cycleId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<Record<string, unknown>>(request);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "cycle",
        "update",
        await restRowId(stub, user.id, "cycle", params, params.cycleId),
        body
      )
    )
  );
});

route("DELETE", "/api/v1/workspaces/:slug/projects/:projectId/cycles/:cycleId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "cycle",
        "delete",
        await restRowId(stub, user.id, "cycle", params, params.cycleId),
        {}
      )
    )
  );
});

// Modules
route("GET", "/api/v1/workspaces/:slug/projects/:projectId/modules{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListModules(user.id, params.projectId!)));
});

route("POST", "/api/v1/workspaces/:slug/projects/:projectId/modules{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = { project_id: pid, ...body };
  return json(unwrap(await stub.restSubmitOp(user.id, "module", "create", id, fields)), { status: 201 });
});

route("PATCH", "/api/v1/workspaces/:slug/projects/:projectId/modules/:moduleId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<Record<string, unknown>>(request);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "module",
        "update",
        await restRowId(stub, user.id, "module", params, params.moduleId),
        body
      )
    )
  );
});

route("DELETE", "/api/v1/workspaces/:slug/projects/:projectId/modules/:moduleId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "module",
        "delete",
        await restRowId(stub, user.id, "module", params, params.moduleId),
        {}
      )
    )
  );
});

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

// MCP (Model Context Protocol)

// Streamable HTTP transport: everything goes over POST. We send no server-initiated messages and
// keep no sessions, so GET and DELETE are refused as the specification asks.
// /readonly offers only the tools that change nothing.
for (const [path, readOnly] of [
  ["/api/v1/mcp{/}?", false],
  ["/api/v1/mcp/readonly{/}?", true],
] as const) {
  for (const method of ["GET", "DELETE"])
    route(method, path, () => new Response(null, { status: 405, headers: { allow: "POST" } }));
  route("POST", path, async (request, env) => {
    try {
      const caller = await authenticate(request, env);
      const reads = readOnly || (!caller.session && caller.scope === "mcp:read");
      return await handleMcp(request, env, caller.user, reads, (slug) =>
        checkAccess(env, request, caller, normaliseSlug(slug))
      );
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 401)) throw error;
      const refused = errorResponse(error);
      refused.headers.set("www-authenticate", mcpChallenge(env, readOnly, request.headers.has("authorization")));
      return refused;
    }
  });
}

// Live doc editing. The editor opens <origin>/collaboration?workspaceSlug=... and names the doc
// inside each message; the workspace object checks access per doc (see workspace/collab.ts).
route("GET", "/collaboration", async (request, env, _params, url) => {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "websocket_required");
  const upgrade = await socketRequest(request, env, "/collab");
  const { stub } = await resolveWorkspace(env, url.searchParams.get("workspaceSlug") ?? "");
  return stub.fetch(upgrade);
});

// Operations (instance admins)
// Backups, restores and alert tests for the runbook (docs/operations.md). Scripts call these
// with the session token from /api/auth/login as a bearer token.

const requireInstanceAdmin = async (request: Request, env: Env) => {
  const { user } = await authenticateSession(request, env);
  if (!user.isInstanceAdmin) throw new HttpError(403, "instance_admin_required");
  return user;
};

const backupDay = async (request: Request) => {
  const { date } = await readJson<{ date?: unknown }>(request);
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "date_required");
  return date;
};

// Provider connections

/**
 * The signing secret of a connection, for the person who made it. It is derived, not stored
 * (workspace/hooks.ts), so there is nothing to leak from the database or a backup.
 */
route("GET", "/api/workspaces/:slug/agile-hooks/:integrationId/secret", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.integrationId)) throw new HttpError(404, "not_found");
  if ((await stub.hookOwner(params.integrationId)) !== user.id) throw new HttpError(404, "not_found");
  return json({ secret: await webhookSecret(env.SESSION_SECRET, workspace.id, params.integrationId) });
});

/** Stores a Slack connection's incoming-webhook address (workspace/slack.ts), for whoever made it. */
route("PUT", "/api/workspaces/:slug/agile-hooks/:integrationId/slack-url", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.integrationId)) throw new HttpError(404, "not_found");
  const { url } = await readJson<{ url?: unknown }>(request);
  unwrap(await stub.setSlackWebhook(user.id, params.integrationId, typeof url === "string" ? url : ""));
  return new Response(null, { status: 204 });
});

/**
 * Receives a GitHub, GitLab or Bitbucket webhook. There is no session: the request is trusted
 * only if it carries the connection's signature, which is checked here, before the workspace's
 * Durable Object is woken. A forged request therefore costs one HMAC and touches no data.
 */
// A trailing slash is accepted too: the address is pasted into the provider by hand.
route("POST", "/api/agile-hooks/:workspaceId/:integrationId{/}?", async (request, env, params) => {
  const { workspaceId, integrationId } = params;
  if (!isId(workspaceId) || !isId(integrationId)) throw new HttpError(404, "not_found");
  const body = await readBody(request, MAX_HOOK_BYTES);
  const secret = await webhookSecret(env.SESSION_SECRET, workspaceId, integrationId);
  const verified = await verifiedProviders(secret, request.headers, body);
  if (verified.length === 0) throw new HttpError(403, "invalid_webhook_signature");
  const result = await workspaceStub(env, workspaceId).receiveHook({
    integrationId,
    verified,
    event:
      request.headers.get("x-github-event") ??
      request.headers.get("x-gogs-event") ??
      request.headers.get("x-event-key") ??
      "",
    body: new TextDecoder().decode(body),
    eventKey: await sha256Hex(body),
  });
  return new Response(result.body, {
    status: result.status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
});

route("POST", "/api/admin/workspaces/:slug/backup", async (request, env, params) => {
  await requireInstanceAdmin(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.writeBackup()));
});

route("GET", "/api/admin/workspaces/:slug/backups", async (request, env, params) => {
  await requireInstanceAdmin(request, env);
  const { workspace } = await resolveWorkspace(env, params.slug!);
  const listed = await env.FILES.list({ prefix: `backups/workspaces/${workspace.id}/` });
  const backups = listed.objects
    .map((o) => ({ date: o.key.split("/").at(-1)!.replace(".json.gz", ""), bytes: o.size, uploaded: o.uploaded }))
    .toSorted((a, b) => b.date.localeCompare(a.date));
  return json({ workspaceId: workspace.id, backups });
});

route("POST", "/api/admin/workspaces/:slug/restore", async (request, env, params) => {
  await requireInstanceAdmin(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const key = workspaceBackupKey(workspace.id, await backupDay(request));
  return json({ key, ...unwrap(await stub.restoreBackup(key, "replace")) });
});

route("POST", "/api/admin/auth/backup", async (request, env) => {
  await requireInstanceAdmin(request, env);
  return json(await authStub(env).writeBackup());
});

route("POST", "/api/admin/auth/restore", async (request, env) => {
  await requireInstanceAdmin(request, env);
  const key = authBackupKey(await backupDay(request));
  return json({ key, ...unwrap(await authStub(env).restoreBackup(key)) });
});

route("POST", "/api/admin/restore-test", async (request, env) => {
  await requireInstanceAdmin(request, env);
  return json(await runRestoreTest(env, defaultDeps()));
});

route("POST", "/api/admin/alerts/test", async (request, env) => {
  const user = await requireInstanceAdmin(request, env);
  const result = await sendAlert(
    env,
    `test-${Date.now()}`,
    "Test alert",
    `A test alert requested by ${user.email}. Alerts reach this address.`,
    defaultDeps()
  );
  return json({ result });
});

// Feedback

/** Help menu > Send feedback: { kind: bug | idea | question | other, message, page?, workspaceSlug? }. */
route("POST", "/api/feedback", async (request, env) => {
  const { user } = await authenticate(request, env);
  const body = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await authStub(env).submitFeedback(user.id, body)), { status: 201 });
});

/** One CSV cell. A leading = + - @ would run as a formula in a spreadsheet; an apostrophe keeps it text. */
const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

/** Turns off two-factor sign-in for someone locked out: { email }. Their password or email link still applies. */
route("POST", "/api/admin/two-factor/reset", async (request, env) => {
  const admin = await requireInstanceAdmin(request, env);
  const email = normaliseEmail((await readJson<{ email?: unknown }>(request)).email);
  // An admin's own needs a code, in Profile > Security, like everyone's.
  if (email === admin.email) throw new HttpError(400, "own_account");
  if (!(await authStub(env).resetTwoFactor(email))) throw new HttpError(404, "two_factor_not_on");
  return json({ ok: true });
});

/** Everything people sent, newest first; ?format=csv downloads it as a spreadsheet. */
route("GET", "/api/admin/feedback", async (request, env) => {
  const user = await requireInstanceAdmin(request, env);
  const feedback = unwrap(await authStub(env).listFeedback(user.id));
  if (new URL(request.url).searchParams.get("format") !== "csv") return json({ feedback });
  const cell = csvCell;
  const rows = feedback.map((f) =>
    [new Date(f.created_at * 1000).toISOString(), f.email, f.kind, f.workspace_slug, f.page, f.message].map(cell)
  );
  const csv = [["Time (UTC)", "From", "Kind", "Workspace", "Page", "Message"].map(cell), ...rows]
    .map((row) => row.join(","))
    .join("\r\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="incursion-feedback.csv"',
      "cache-control": "no-store",
    },
  });
});

// Help > Diagnostics: what to paste into a bug report. Presence of settings only, never values.
route("GET", "/api/admin/diagnostics", async (request, env) => {
  await requireInstanceAdmin(request, env);
  const auth = authStub(env);
  return json({
    hosting: env.SELF_HOSTED === "1" ? "self-hosted" : "cloudflare",
    compatibilityDate: COMPATIBILITY_DATE,
    syncProtocol: PROTOCOL_VERSION,
    clientSchema: CLIENT_SCHEMA_VERSION,
    workspaceSchema: WORKSPACE_SCHEMA_VERSION,
    authSchema: AUTH_MIGRATIONS.length,
    origin: env.APP_ORIGIN,
    signUp: env.ALLOW_SIGNUP === "1" ? "open" : "invitation only",
    email: { mode: env.MAIL_MODE || "not set", ready: await auth.mailReady() },
    configured: {
      rsaSigningKey: Boolean(env.RSA_SIGNING_KEY),
      rsaSealingKey: Boolean(env.RSA_SEALING_KEY),
      alertRecipient: Boolean(env.ALERT_EMAIL_TO),
      googleSignIn: Boolean(env.GOOGLE_CLIENT_ID),
      githubSignIn: Boolean(env.GITHUB_OAUTH_CLIENT_ID),
      gitlabSignIn: Boolean(env.GITLAB_OAUTH_CLIENT_ID),
    },
    ...(await auth.recentErrors()),
    generatedAt: new Date().toISOString(),
  });
});

// Help > Instance settings: soft guardrails. Defaults: anyone creates workspaces, no storage cap.
route("GET", "/api/admin/settings", async (request, env) => {
  await requireInstanceAdmin(request, env);
  return json(await authStub(env).instanceSettings());
});

route("PUT", "/api/admin/settings", async (request, env) => {
  await requireInstanceAdmin(request, env);
  const body = await readJson<{ workspaceCreation?: unknown; attachmentCapMb?: unknown }>(request);
  if (!WORKSPACE_CREATION.includes(body.workspaceCreation as TWorkspaceCreation))
    throw new HttpError(400, "invalid_workspace_creation");
  const cap = body.attachmentCapMb ?? null;
  if (cap !== null && !(Number.isInteger(cap) && (cap as number) > 0 && (cap as number) <= 10_000_000))
    throw new HttpError(400, "invalid_attachment_cap");
  return json(
    await authStub(env).setInstanceSettings({
      workspaceCreation: body.workspaceCreation as TWorkspaceCreation,
      attachmentCapMb: cap as number | null,
    })
  );
});

route("GET", "/api/admin/safety-nets", async (request, env) => {
  await requireInstanceAdmin(request, env);
  const tests = await env.FILES.list({ prefix: "backups/restore-tests/" });
  const latest = tests.objects.toSorted((a, b) => b.key.localeCompare(a.key))[0];
  const auth = await env.FILES.list({ prefix: "backups/auth/" });
  return json({
    configured: {
      email: await authStub(env).mailReady(),
      alertRecipient: Boolean(env.ALERT_EMAIL_TO),
      analytics: Boolean(env.CF_ACCOUNT_ID && env.CF_ANALYTICS_TOKEN),
    },
    latestAuthExport:
      auth.objects
        .map((o) => o.key)
        .toSorted()
        .at(-1) ?? null,
    latestRestoreTest: latest ? await (await env.FILES.get(latest.key))?.json() : null,
  });
});

// Entry point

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
  // A route that chose for itself (profile images, the chat stream) keeps its choice.
  if (!secured.headers.has("cache-control")) secured.headers.set("cache-control", "no-store");
  secured.headers.set("x-content-type-options", "nosniff");
  secured.headers.set("referrer-policy", "same-origin");
  return secured;
};

/** The error response; unexpected errors are also kept, redacted, for the admin diagnostics. */
const failed = (thrown: unknown, env: Env, url: URL, ctx: ExecutionContext) => {
  if (!(thrown instanceof HttpError)) {
    const message = redact(thrown instanceof Error ? `${thrown.name}: ${thrown.message}` : String(thrown));
    ctx.waitUntil(
      authStub(env)
        .recordError({ path: redactPath(url.pathname), message })
        .catch(() => undefined)
    );
  }
  return withSecurityHeaders(errorResponse(thrown));
};

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    // Published projects' public pages set their own headers (public-board.ts).
    if (url.pathname.startsWith("/spaces/")) {
      try {
        return await handleApi(request, env, url);
      } catch (error) {
        return failed(error, env, url, ctx);
      }
    }
    // The public half of RSA_SIGNING_KEY, for webhook receivers (src/keys.ts).
    if (url.pathname === "/.well-known/jwks.json") {
      return Response.json(await jwks(env), {
        headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" },
      });
    }
    // How apps find our sign-in (auth/oauth.ts). An app tries several names here: the ones we do not
    // have must be a plain 404, not the web app's page.
    if (/^\/\.well-known\/(oauth|openid)-/.test(url.pathname)) {
      const metadata = oauthMetadata(url.pathname, env);
      return Response.json(metadata ?? { error: "not_found" }, {
        status: metadata ? 200 : 404,
        headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" },
      });
    }
    if (!url.pathname.startsWith("/api/") && url.pathname !== "/collaboration") {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("not found", { status: 404 });
    }
    try {
      return withSecurityHeaders(await handleApi(request, env, url));
    } catch (error) {
      return failed(error, env, url, ctx);
    }
  },

  // Mail to a project's address, from Cloudflare Email Routing.
  async email(message, env) {
    await receiveEmail(message, env);
  },

  // Hourly: usage and error checks; the restore test at 03:xx UTC (see src/ops/scheduled.ts).
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduled(env, { ...defaultDeps(), now: () => new Date(controller.scheduledTime) }));
  },
} satisfies ExportedHandler<Env>;
