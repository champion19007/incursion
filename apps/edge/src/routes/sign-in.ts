// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { CHAT_APPS } from "../auth/chat";
import {
  exchangeGitHubCode,
  GITHUB_OAUTH_COOKIE,
  githubAuthUrl,
  githubEnabled,
  githubPerson,
  type TGitHubClient,
} from "../auth/github";
import {
  exchangeGitLabCode,
  GITLAB_OAUTH_COOKIE,
  gitlabAuthUrl,
  gitlabEnabled,
  gitlabPerson,
  type TGitLabClient,
} from "../auth/gitlab";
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
} from "../auth/google";
import { messagePage } from "../auth/page";
import {
  addGithubWebhook,
  githubRepositories,
  githubRepositoriesUrl,
  gitlabRepositories,
  gitlabRepositoriesUrl,
  isGithubRepository,
} from "../auth/repositories";
import { authStub } from "../auth/stub";
import { randomToken, signSessionToken } from "../auth/tokens";
import type { Env } from "../env";
import { getCookie, HttpError, json, normaliseEmail, readJson, sessionCookie } from "../http";
import { webhookSecret } from "../workspace/hooks";
import { isId } from "../workspace/sync/validate";
import {
  afterSignIn,
  allowSignup,
  authenticateSession,
  clientIp,
  requireInstanceAdmin,
  resolveWorkspace,
  signedIn,
  unwrap,
} from "./caller";
import { route } from "./router";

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

/** Names the workspace and the inviter to whoever holds the invitation's link; no addresses. */
route("GET", "/api/auth/invitations/:id", async (_request, env, params) => {
  const invitation = isId(params.id) ? await authStub(env).invitationSummary(params.id) : null;
  if (!invitation) throw new HttpError(404, "invitation_not_found");
  return json(invitation);
});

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
export const givenCode = (body: { code?: unknown }) =>
  typeof body.code === "string" ? body.code.slice(0, 100) : undefined;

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
export const repositoriesKey = (id: string) => `${id}-repositories`;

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
