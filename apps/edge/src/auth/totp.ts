// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Codes from an authenticator app (TOTP, RFC 6238: SHA-1, 6 digits, a new one every 30 seconds, which
// is what every app supports), and the one-time recovery codes for when the app is lost.

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
export const RECOVERY_CODE_COUNT = 10;

/** An authenticator key: 160 bits, as base32. */
export const isTotpKey = (value: unknown): value is string => typeof value === "string" && /^[A-Z2-7]{32}$/.test(value);

const fromBase32 = (text: string) => {
  const bits = [...text].map((char) => BASE32.indexOf(char).toString(2).padStart(5, "0")).join("");
  return Uint8Array.from(bits.match(/.{8}/g) ?? [], (byte) => Number.parseInt(byte, 2));
};

/** The number of the 30-second step a two-factor code belongs to. */
export const totpStepAt = (seconds: number) => Math.floor(seconds / STEP_SECONDS);

/** The code an authenticator app shows during one 30-second step. */
export const totpCode = async (key: string, step: number) => {
  const hmac = await crypto.subtle.importKey("raw", fromBase32(key), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(step));
  const digest = new DataView(await crypto.subtle.sign("HMAC", hmac, counter.buffer));
  const offset = digest.getUint8(19) & 0xf;
  return String((digest.getUint32(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};

/** The step a code belongs to, now or one step either side (clocks differ), or null when it is wrong. */
export const matchTotp = async (key: string, code: string, nowSeconds: number) => {
  const current = totpStepAt(nowSeconds);
  const steps = [current, current - 1, current + 1];
  const codes = await Promise.all(steps.map((step) => totpCode(key, step)));
  return steps.find((_step, index) => codes[index] === code) ?? null;
};

/** What a person typed, without the spaces and dashes codes are shown with. */
export const normaliseCode = (code: string) => code.replace(/[\s-]/g, "").toUpperCase();

/** 80 random bits, so its plain SHA-256 hash cannot be reversed by trying them all: "ABCD-EFGH-IJKL-MNOP". */
export const newRecoveryCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => BASE32[byte & 31])
    .join("")
    .replace(/(.{4})(?=.)/g, "$1-");
