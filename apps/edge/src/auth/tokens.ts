// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Compact signed tokens: "v1.<base64url(json payload)>.<base64url(HMAC-SHA256)>".
// Verification is local (no Durable Object call); revocation is checked by the AuthDO
// where it matters (WebSocket connect, refresh).

export type TSessionClaims = {
  /** Session id (row in the AuthDO sessions table). */
  sid: string;
  /** User id. */
  uid: string;
  /** Expiry, seconds since epoch. */
  exp: number;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const base64url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

export const fromBase64url = (value: string): Uint8Array => {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
};

export const randomToken = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));

export const sha256Hex = async (value: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

const hmacKey = (secret: string) => {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
};

export const signSessionToken = async (claims: TSessionClaims, secret: string): Promise<string> => {
  const payload = base64url(encoder.encode(JSON.stringify(claims)));
  const signed = `v1.${payload}`;
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(signed));
  return `${signed}.${base64url(new Uint8Array(signature))}`;
};

/** Returns the claims of a valid, unexpired token, otherwise null. Constant-time signature check. */
export const verifySessionToken = async (
  token: string | undefined,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<TSessionClaims | null> => {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      fromBase64url(parts[2]),
      encoder.encode(`${parts[0]}.${parts[1]}`)
    );
  } catch {
    return null;
  }
  if (!valid) return null;
  try {
    const claims = JSON.parse(decoder.decode(fromBase64url(parts[1]))) as TSessionClaims;
    if (typeof claims.sid !== "string" || typeof claims.uid !== "string" || typeof claims.exp !== "number") return null;
    return claims.exp > nowSeconds ? claims : null;
  } catch {
    return null;
  }
};
