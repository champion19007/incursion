// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { hashPassword, MAX_PBKDF2_ITERATIONS, needsRehash, verifyPassword } from "../src/auth/password";

// Made outside this code, with Python's hashlib.pbkdf2_hmac.
const HASH_1K = "pbkdf2_sha256$1000$Qx7pLmN2sT9vYz$FnIUMDa4CXcnSOO05yif6oKyU+yaKs+BmekUQzITK2U=";
const HASH_1M = "pbkdf2_sha256$1000000$Qx7pLmN2sT9vYz$ibQvObZb3qa91mZY0ccCPNZCI7Cln3tYlO+wR5/z69o=";
const PASSWORD = "correct horse battery";

describe("password hashing", () => {
  it("verifies hashes made elsewhere, up to 1,000,000 iterations", async () => {
    expect(await verifyPassword(PASSWORD, HASH_1K)).toBe("valid");
    expect(await verifyPassword(PASSWORD, HASH_1M)).toBe("valid");
    expect(await verifyPassword("wrong", HASH_1K)).toBe("invalid");
  });

  it("produces hashes that verify", async () => {
    const hash = await hashPassword(PASSWORD, 1000);
    expect(hash).toMatch(/^pbkdf2_sha256\$1000\$[A-Za-z0-9]{22}\$[A-Za-z0-9+/]{43}=$/);
    expect(await verifyPassword(PASSWORD, hash)).toBe("valid");
    expect(await verifyPassword(`${PASSWORD}!`, hash)).toBe("invalid");
  });

  it("salts every hash", async () => {
    expect(await hashPassword(PASSWORD, 1000)).not.toBe(await hashPassword(PASSWORD, 1000));
  });

  it("reports hashes it cannot check as unsupported", async () => {
    const tooMany = ["pbkdf2_sha256", String(MAX_PBKDF2_ITERATIONS + 1), "salt", "AAAA"].join("$");
    expect(await verifyPassword(PASSWORD, tooMany)).toBe("unsupported");
    expect(await verifyPassword(PASSWORD, "argon2$argon2id$v=19$m=102400,t=2,p=8$abc$def")).toBe("unsupported");
    expect(await verifyPassword(PASSWORD, "!unusable")).toBe("unsupported");
    expect(await verifyPassword(PASSWORD, null)).toBe("invalid");
  });

  it("flags weaker hashes for upgrade but never downgrades stronger ones", () => {
    expect(needsRehash(HASH_1K, 600_000)).toBe(true);
    expect(needsRehash(HASH_1M, 600_000)).toBe(false);
    expect(needsRehash("argon2$x", 600_000)).toBe(true);
  });
});
