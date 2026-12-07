// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Encrypts small secrets the server must keep (a Slack webhook address, a Gmail refresh token)
// with a key derived from SESSION_SECRET. `purpose` separates keys per kind of secret and `bound`
// ties a ciphertext to its row, so one cannot be copied over another. Backups hold only ciphertext.

const encoder = new TextEncoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const keyFor = async (sessionSecret: string, purpose: string) => {
  const base = await crypto.subtle.importKey("raw", encoder.encode(sessionSecret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(purpose) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
};

/** "iv.ciphertext" in base64. */
export const seal = async (sessionSecret: string, purpose: string, bound: string, plain: string) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const params = { name: "AES-GCM", iv, additionalData: encoder.encode(bound) };
  const data = await crypto.subtle.encrypt(params, await keyFor(sessionSecret, purpose), encoder.encode(plain));
  return `${b64(iv)}.${b64(new Uint8Array(data))}`;
};

export const unseal = async (sessionSecret: string, purpose: string, bound: string, sealed: string) => {
  const [iv = "", data = ""] = sealed.split(".");
  const params = { name: "AES-GCM", iv: unb64(iv), additionalData: encoder.encode(bound) };
  const plain = await crypto.subtle.decrypt(params, await keyFor(sessionSecret, purpose), unb64(data));
  return new TextDecoder().decode(plain);
};
