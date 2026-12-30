// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// "Sign in with GitLab" (a gitlab.com OAuth application). GitLab gives the account's primary email,
// which we trust only once GitLab has confirmed it; the rest is the same round trip as GitHub
// (auth/github.ts), routed by the shared code in index.ts.

export const GITLAB_URL = "https://gitlab.com";
export const GITLAB_OAUTH_COOKIE = "qq_gitlab_oauth";

export type TGitLabConfig = {
  GITLAB_OAUTH_CLIENT_ID?: string | undefined;
  GITLAB_OAUTH_CLIENT_SECRET?: string | undefined;
};
export type TGitLabClient = { GITLAB_OAUTH_CLIENT_ID: string; GITLAB_OAUTH_CLIENT_SECRET: string };

/** Whether this server has the keys for GitLab sign-in. */
export const gitlabEnabled = (env: TGitLabConfig) =>
  Boolean(env.GITLAB_OAUTH_CLIENT_ID && env.GITLAB_OAUTH_CLIENT_SECRET);

/** Where GitLab sends the browser back to. */
export const gitlabRedirectUri = (appOrigin: string) => `${new URL(appOrigin).origin}/api/auth/gitlab/callback`;

/** The default, read_user, is the profile and email: nothing that can change anything. */
export const gitlabAuthUrl = (env: TGitLabClient, appOrigin: string, state: string, scope = "read_user") => {
  const url = new URL(`${GITLAB_URL}/oauth/authorize`);
  url.searchParams.set("client_id", env.GITLAB_OAUTH_CLIENT_ID);
  url.searchParams.set("redirect_uri", gitlabRedirectUri(appOrigin));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scope);
  url.searchParams.set("state", state);
  return url.toString();
};

/** Swaps the one-time code for an access token. */
export const exchangeGitLabCode = async (env: TGitLabClient, appOrigin: string, code: string, fetcher = fetch) => {
  const response = await fetcher(`${GITLAB_URL}/oauth/token`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GITLAB_OAUTH_CLIENT_ID,
      client_secret: env.GITLAB_OAUTH_CLIENT_SECRET,
      code,
      grant_type: "authorization_code",
      redirect_uri: gitlabRedirectUri(appOrigin),
    }),
  });
  const body = response.ok ? ((await response.json()) as { access_token?: unknown }) : {};
  if (typeof body.access_token !== "string" || !body.access_token) throw new Error(`gitlab_token_${response.status}`);
  return body.access_token;
};

/** The person the token belongs to: their email only if GitLab has confirmed it, and a display name. */
export const gitlabPerson = async (accessToken: string, fetcher = fetch) => {
  const response = await fetcher(`${GITLAB_URL}/api/v4/user`, {
    headers: { accept: "application/json", authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`gitlab_api_${response.status}`);
  const user = (await response.json()) as {
    email?: unknown;
    confirmed_at?: unknown;
    name?: unknown;
    username?: unknown;
  };
  if (typeof user.email !== "string" || !user.email || !user.confirmed_at) return null;
  const name =
    typeof user.name === "string" && user.name ? user.name : typeof user.username === "string" ? user.username : "";
  return { email: user.email.toLowerCase(), name };
};
