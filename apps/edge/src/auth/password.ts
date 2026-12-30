// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Password hashes use Django's text format, "pbkdf2_sha256$<iterations>$<salt>$<base64 hash>",
// so hashes exported from the existing Postgres database (phase 7) keep working.
// Hashing runs inside the AuthDO, never in the request-routing Worker.

const encoder = new TextEncoder();

/** OWASP's recommendation for PBKDF2-HMAC-SHA256 (about 90 ms of CPU in workerd). */
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
/** Stored hashes above this are refused rather than computed (guards against absurd values). */
export const MAX_PBKDF2_ITERATIONS = 2_000_000;
/**
 * Used if the runtime refuses the configured count. Local workerd accepts millions of
 * iterations; some Cloudflare runtimes have been reported to stop at 100,000.
 */
export const FALLBACK_PBKDF2_ITERATIONS = 100_000;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 256;

const SALT_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const randomSalt = (length = 22) => {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((byte) => SALT_CHARS[byte % SALT_CHARS.length]).join("");
};

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

const derive = async (password: string, salt: string, iterations: number) => {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(salt), iterations },
    key,
    256
  );
  return new Uint8Array(bits);
};

/** Compares two secrets without the time taken showing how much of them matched. */
export const timingSafeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
};

/** Whether a new password has an allowed length. */
export const isAcceptablePassword = (password: string) =>
  password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH;

/** The salted hash to store for a password. */
export const hashPassword = async (password: string, iterations = DEFAULT_PBKDF2_ITERATIONS): Promise<string> => {
  const salt = randomSalt();
  let rounds = Math.min(iterations, MAX_PBKDF2_ITERATIONS);
  let derived: Uint8Array;
  try {
    derived = await derive(password, salt, rounds);
  } catch (error) {
    if (rounds <= FALLBACK_PBKDF2_ITERATIONS) throw error;
    console.warn(`PBKDF2 with ${rounds} iterations refused; using ${FALLBACK_PBKDF2_ITERATIONS}`);
    rounds = FALLBACK_PBKDF2_ITERATIONS;
    derived = await derive(password, salt, rounds);
  }
  return `pbkdf2_sha256$${rounds}$${salt}$${toBase64(derived)}`;
};

/** True when a stored hash is weaker than the current setting and should be replaced at next login. */
export const needsRehash = (stored: string, iterations: number) => {
  const [algorithm, iterationText] = stored.split("$");
  return algorithm !== "pbkdf2_sha256" || Number(iterationText) < Math.min(iterations, MAX_PBKDF2_ITERATIONS);
};

export type TVerifyResult = "valid" | "invalid" | "unsupported";

/**
 * "unsupported" means the stored hash cannot be checked here (another algorithm, an absurd
 * iteration count, or one the runtime refuses). The caller then asks the user to sign in with a
 * magic link and set a new password. Django's default (1,000,000 iterations) is supported.
 */
export const verifyPassword = async (password: string, stored: string | null): Promise<TVerifyResult> => {
  if (!stored) return "invalid";
  const [algorithm, iterationText, salt, expected] = stored.split("$");
  const iterations = Number(iterationText);
  if (algorithm !== "pbkdf2_sha256" || !Number.isInteger(iterations) || !salt || !expected) return "unsupported";
  if (iterations < 1 || iterations > MAX_PBKDF2_ITERATIONS) return "unsupported";
  let actual: string;
  try {
    actual = toBase64(await derive(password, salt, iterations));
  } catch {
    return "unsupported";
  }
  return timingSafeEqual(actual, expected) ? "valid" : "invalid";
};
