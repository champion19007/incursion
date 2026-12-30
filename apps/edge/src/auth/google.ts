// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Google OAuth 2.0 (one Google Cloud OAuth client, two uses):
// - "signin": "Continue with Google". Google tells us a verified email; we sign that person in.
// - "gmail": an instance admin lets the app send its emails from their Gmail (gmail.send scope);
//   the refresh token is kept encrypted in the AuthDO (seal.ts).
// The browser round trip is protected by a random state value that must match an HttpOnly cookie
// set when the flow started, so another site cannot finish a flow on someone's behalf.

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const OAUTH_COOKIE = "qq_google_oauth";
/** How long someone has to finish choosing their Google account. */
export const OAUTH_COOKIE_SECONDS = 600;

export type TGooglePurpose = "signin" | "gmail";
/** What a round trip to Google, GitHub or GitLab is for; the last two are auth/repositories.ts. */
export type TOauthPurpose = TGooglePurpose | "repositories" | "webhook";
const PURPOSES = new Set<string | undefined>(["signin", "gmail", "repositories", "webhook"] satisfies TOauthPurpose[]);

export type TGoogleConfig = { GOOGLE_CLIENT_ID?: string | undefined; GOOGLE_CLIENT_SECRET?: string | undefined };
/** A configured client (see googleEnabled). */
export type TGoogleClient = { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string };

/** Whether this server has the keys for Google sign-in. */
export const googleEnabled = (env: TGoogleConfig) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

/** New accounts through Google: open when sign-up is open, or when Google sign-up alone is. */
export const googleSignupAllowed = (env: {
  ALLOW_SIGNUP?: string | undefined;
  ALLOW_GOOGLE_SIGNUP?: string | undefined;
}) => env.ALLOW_SIGNUP === "1" || env.ALLOW_GOOGLE_SIGNUP === "1";

/** Where Google sends the browser back to. */
export const redirectUri = (appOrigin: string) => `${new URL(appOrigin).origin}/api/auth/google/callback`;

/** Only a path on this site may be returned to after sign-in: never another origin. */
export const safeNextPath = (value: unknown) =>
  typeof value === "string" && /^\/(?![/\\])[\w\-./?=&%#]*$/.test(value) ? value : "/";

/** The cookie holds state, purpose and where to return, joined by "|". */
export const oauthCookieValue = (state: string, purpose: TOauthPurpose, next: string) =>
  [state, purpose, encodeURIComponent(next)].join("|");

/** Reads the cookie set before leaving for the provider; null when it is missing or damaged. */
export const parseOauthCookie = (value: string | undefined) => {
  const [state, purpose, next] = (value ?? "").split("|");
  if (!state || !PURPOSES.has(purpose)) return null;
  return { state, purpose: purpose as TOauthPurpose, next: safeNextPath(decodeURIComponent(next ?? "")) };
};

/** The Google page that asks for approval, to sign in or to send mail with Gmail. */
export const googleAuthUrl = (env: TGoogleClient, appOrigin: string, purpose: TGooglePurpose, state: string) => {
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri(appOrigin));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  if (purpose === "signin") {
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("prompt", "select_account");
  } else {
    // Offline access and a fresh consent, so Google returns a refresh token.
    url.searchParams.set("scope", `openid email ${GMAIL_SEND_SCOPE}`);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
  }
  return url.toString();
};

type TTokens = { id_token?: string; access_token?: string; refresh_token?: string; scope?: string };

const tokenRequest = async (env: TGoogleClient, fields: Record<string, string>, fetcher: typeof fetch) => {
  const response = await fetcher(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...fields }),
  });
  // Google's error bodies can echo request details; keep only the status.
  if (!response.ok) throw new Error(`google_token_${response.status}`);
  return (await response.json()) as TTokens;
};

/** Swaps the code Google sent back for tokens. */
export const exchangeCode = (env: TGoogleClient, appOrigin: string, code: string, fetcher = fetch) =>
  tokenRequest(env, { code, grant_type: "authorization_code", redirect_uri: redirectUri(appOrigin) }, fetcher);

/** A new short-lived access token from a saved refresh token. */
export const refreshAccessToken = async (env: TGoogleClient, refreshToken: string, fetcher = fetch) => {
  const tokens = await tokenRequest(env, { refresh_token: refreshToken, grant_type: "refresh_token" }, fetcher);
  if (!tokens.access_token) throw new Error("google_no_access_token");
  return tokens.access_token;
};

const base64urlDecode = (text: string) => {
  const padded = text
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .padEnd(Math.ceil(text.length / 4) * 4, "=");
  return new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)));
};

/**
 * The person an ID token names. The token came straight from Google's token endpoint over TLS, so
 * its signature need not be checked (OpenID Connect Core 3.1.3.7); its audience, issuer, expiry
 * and verified email still are.
 */
export const idTokenPerson = (idToken: string | undefined, clientId: string, nowSeconds: number) => {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(base64urlDecode(payload)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const issuerOk = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
  const unexpired = typeof claims.exp === "number" && claims.exp > nowSeconds;
  if (claims.aud !== clientId || !issuerOk || !unexpired) return null;
  if (claims.email_verified !== true || typeof claims.email !== "string") return null;
  return { email: claims.email.toLowerCase(), name: typeof claims.name === "string" ? claims.name : "" };
};

// Sending through Gmail

const base64url = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

/** A header value as RFC 2047 UTF-8, which also keeps line breaks out of the headers. */
const encodedWord = (value: string) => `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(value)))}?=`;

/** A plain-text email in the raw form Gmail's API takes. */
export const rawEmail = (from: string, to: string, subject: string, text: string) =>
  base64url(
    [
      `From: ${from.replace(/[\r\n]/g, "")}`,
      `To: ${to.replace(/[\r\n]/g, "")}`,
      `Subject: ${encodedWord(subject)}`,
      // Mail systems do not auto-reply to it, and it never becomes a work item (inbound-email.ts).
      "Auto-Submitted: auto-generated",
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      text,
    ].join("\r\n")
  );
