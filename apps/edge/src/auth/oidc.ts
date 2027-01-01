// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Single sign-on with OpenID Connect (Okta, Microsoft Entra ID, Google Workspace, Auth0, OneLogin,
// JumpCloud...): the authorization code flow with PKCE, state and nonce. The ID token comes
// straight from the provider's token endpoint over TLS, so its signature need not be checked
// (OpenID Connect Core 3.1.3.7); its issuer, audience, expiry and nonce are.

export const SSO_COOKIE = "qq_sso";
export const SSO_COOKIE_SECONDS = 600;

export type TOidcProvider = { issuer: string; authorization_endpoint: string; token_endpoint: string };

const b64url = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

/** A random value for the state, nonce and verifier of a sign-in. */
export const randomToken = (size = 32) => b64url(crypto.getRandomValues(new Uint8Array(size)));

/** PKCE (RFC 7636, S256): the challenge sent now for the verifier sent with the code. */
export const pkceChallenge = async (verifier: string) =>
  b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

/** "https://acme.okta.com/" and "https://acme.okta.com" are the same issuer. */
export const normaliseIssuer = (issuer: string) => issuer.trim().replace(/\/+$/, "");

/** Whether this can be a sign-in provider's address: https, with no query or fragment. */
export const isIssuer = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.search && !url.hash;
  } catch {
    return false;
  }
};

const https = (value: unknown) => typeof value === "string" && value.startsWith("https://");

/** The provider's discovery document, which must name itself as this issuer and use https endpoints. */
export const discover = async (issuer: string, fetcher: typeof fetch = fetch): Promise<TOidcProvider> => {
  const base = normaliseIssuer(issuer);
  const response = await fetcher(`${base}/.well-known/openid-configuration`, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error("discovery_failed");
  const doc = (await response.json()) as Record<string, unknown>;
  if (normaliseIssuer(String(doc.issuer ?? "")) !== base) throw new Error("issuer_mismatch");
  if (!https(doc.authorization_endpoint) || !https(doc.token_endpoint)) throw new Error("bad_endpoints");
  return {
    issuer: base,
    authorization_endpoint: String(doc.authorization_endpoint),
    token_endpoint: String(doc.token_endpoint),
  };
};

/** The provider's page that asks for approval. */
export const authorizeUrl = (
  provider: TOidcProvider,
  input: { clientId: string; redirectUri: string; state: string; nonce: string; challenge: string; loginHint: string }
) => {
  const url = new URL(provider.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.loginHint) url.searchParams.set("login_hint", input.loginHint);
  return url.toString();
};

/** Swaps the code for tokens, authenticating with the client secret (client_secret_basic). */
export const exchangeCode = async (
  provider: TOidcProvider,
  input: { clientId: string; clientSecret: string; code: string; redirectUri: string; verifier: string },
  fetcher: typeof fetch = fetch
) => {
  const basic = btoa(`${encodeURIComponent(input.clientId)}:${encodeURIComponent(input.clientSecret)}`);
  const response = await fetcher(provider.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${basic}` },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.verifier,
    }),
  });
  if (!response.ok) throw new Error("token_exchange_failed");
  return (await response.json()) as { id_token?: string };
};

const decodeClaims = (idToken: string): Record<string, unknown> | null => {
  const payload = idToken.split(".")[1];
  if (!payload) return null;
  try {
    const padded = payload.replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(padded + "===".slice((padded.length + 3) % 4));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)))) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
};

/**
 * The person an ID token names, or why it is refused. Microsoft Entra ID may leave out "email" and
 * "email_verified"; then "preferred_username" (an address there) is used, and the caller still
 * requires the address to be at one of the workspace's approved domains.
 */
export const idTokenPerson = (
  idToken: string | undefined,
  expected: { issuer: string; clientId: string; nonce: string; nowSeconds: number }
): { email: string; name: string } | { error: string } => {
  const claims = idToken ? decodeClaims(idToken) : null;
  if (!claims) return { error: "no_id_token" };
  if (normaliseIssuer(String(claims.iss ?? "")) !== normaliseIssuer(expected.issuer)) return { error: "wrong_issuer" };
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(expected.clientId)) return { error: "wrong_audience" };
  if (typeof claims.exp !== "number" || claims.exp <= expected.nowSeconds) return { error: "expired" };
  if (claims.nonce !== expected.nonce) return { error: "wrong_nonce" };
  if (claims.email_verified === false) return { error: "email_not_verified" };
  const email = String(claims.email ?? claims.preferred_username ?? "").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "no_email" };
  return { email, name: typeof claims.name === "string" ? claims.name : "" };
};
