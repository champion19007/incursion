// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// "Sign in with GitLab" (an OAuth application on gitlab.com). Works like GitHub (auth/github.ts):
// GitLab's OpenID Connect userinfo says whether the person's email is verified, and only a verified
// address signs anyone in. The scopes only read the profile; nothing that can change anything.

export const GITLAB_AUTHORIZE_URL = "https://gitlab.com/oauth/authorize";
export const GITLAB_TOKEN_URL = "https://gitlab.com/oauth/token";
export const GITLAB_USERINFO_URL = "https://gitlab.com/oauth/userinfo";
export const GITLAB_OAUTH_COOKIE = "qq_gitlab_oauth";

export type TGitLabConfig = {
  GITLAB_OAUTH_CLIENT_ID?: string | undefined;
  GITLAB_OAUTH_CLIENT_SECRET?: string | undefined;
};
export type TGitLabClient = { GITLAB_OAUTH_CLIENT_ID: string; GITLAB_OAUTH_CLIENT_SECRET: string };

export const gitlabEnabled = (env: TGitLabConfig) =>
  Boolean(env.GITLAB_OAUTH_CLIENT_ID && env.GITLAB_OAUTH_CLIENT_SECRET);

export const gitlabRedirectUri = (appOrigin: string) => `${new URL(appOrigin).origin}/api/auth/gitlab/callback`;

export const gitlabAuthUrl = (env: TGitLabClient, appOrigin: string, state: string) => {
  const url = new URL(GITLAB_AUTHORIZE_URL);
  url.searchParams.set("client_id", env.GITLAB_OAUTH_CLIENT_ID);
  url.searchParams.set("redirect_uri", gitlabRedirectUri(appOrigin));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  return url.toString();
};

/** Swaps the one-time code for an access token. */
export const exchangeGitLabCode = async (env: TGitLabClient, appOrigin: string, code: string, fetcher = fetch) => {
  const response = await fetcher(GITLAB_TOKEN_URL, {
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

/** The person the token belongs to: their email only if GitLab has verified it, and a display name. */
export const gitlabPerson = async (accessToken: string, fetcher = fetch) => {
  const response = await fetcher(GITLAB_USERINFO_URL, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error(`gitlab_userinfo_${response.status}`);
  const info = (await response.json()) as {
    email?: unknown;
    email_verified?: unknown;
    name?: unknown;
    nickname?: unknown;
  };
  if (info.email_verified !== true || typeof info.email !== "string" || !info.email) return null;
  const name =
    typeof info.name === "string" && info.name ? info.name : typeof info.nickname === "string" ? info.nickname : "";
  return { email: info.email.toLowerCase(), name };
};
