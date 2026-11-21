// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
/* oxlint-disable no-await-in-loop -- test steps must run in order (rate limits, polling) */

import { describe, expect, it } from "vitest";
import { base64url, fromBase64url, signSessionToken, verifySessionToken } from "../src/auth/tokens";

const SECRET = "a-test-secret-that-is-long-enough-0123456789";
const claims = { sid: "session-1", uid: "user-1", exp: 2_000_000_000 };

describe("session tokens", () => {
  it("round-trips valid claims", async () => {
    const token = await signSessionToken(claims, SECRET);
    expect(token.startsWith("v1.")).toBe(true);
    expect(await verifySessionToken(token, SECRET, 1_900_000_000)).toEqual(claims);
  });

  it("rejects expired tokens", async () => {
    const token = await signSessionToken(claims, SECRET);
    expect(await verifySessionToken(token, SECRET, claims.exp)).toBeNull();
  });

  it("rejects a token signed with another secret", async () => {
    const token = await signSessionToken(claims, SECRET);
    expect(await verifySessionToken(token, `${SECRET}-other`, 1)).toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const token = await signSessionToken(claims, SECRET);
    const [version, , signature] = token.split(".");
    const forged = base64url(new TextEncoder().encode(JSON.stringify({ ...claims, uid: "admin" })));
    expect(await verifySessionToken(`${version}.${forged}.${signature}`, SECRET, 1)).toBeNull();
  });

  it("rejects malformed input", async () => {
    for (const bad of [undefined, "", "v1", "v1.a", "v2.a.b", "v1.!!!.???", "v1.e30.e30"]) {
      expect(await verifySessionToken(bad, SECRET, 1)).toBeNull();
    }
  });

  it("refuses short secrets", async () => {
    await expect(signSessionToken(claims, "short")).rejects.toThrow(/SESSION_SECRET/);
  });

  it("base64url round-trips arbitrary bytes", () => {
    const bytes = crypto.getRandomValues(new Uint8Array(97));
    expect(fromBase64url(base64url(bytes))).toEqual(bytes);
  });
});
