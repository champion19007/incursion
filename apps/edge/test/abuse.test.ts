// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- requests must be counted in order */

import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { DEFAULT_MAIL_DAILY_LIMIT, IP_LIMITS } from "../src/auth/auth-do";
import { authStub } from "../src/auth/stub";
import { call, callJson, uniqueEmail } from "./helpers";

const fromIp = (ip: string) => ({ "cf-connecting-ip": ip });
const sql = (query: string, ...bindings: unknown[]) =>
  runInDurableObject(authStub(env), (_instance, state) => state.storage.sql.exec(query, ...bindings).toArray());

describe("per-IP limits (checked before any password hashing)", () => {
  it("stops a login spray across many addresses from one IP", async () => {
    const ip = `spray-${crypto.randomUUID()}`;
    for (let i = 0; i < IP_LIMITS.login.limit; i++) {
      const result = await call("/api/auth/login", {
        headers: fromIp(ip),
        body: { email: uniqueEmail("spray"), password: "guess-password" },
      });
      expect(result.status).toBe(401);
    }
    const blocked = await callJson("/api/auth/login", {
      headers: fromIp(ip),
      body: { email: uniqueEmail("spray"), password: "guess-password" },
    });
    expect(blocked).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    // Another client is unaffected.
    const other = await call("/api/auth/login", { body: { email: uniqueEmail(), password: "guess-password" } });
    expect(other.status).toBe(401);
  });

  it("limits sign-ups per IP", async () => {
    const ip = `signup-${crypto.randomUUID()}`;
    for (let i = 0; i < IP_LIMITS.signup.limit; i++) {
      const result = await call("/api/auth/signup", {
        headers: fromIp(ip),
        body: { email: uniqueEmail("bulk"), password: "a-strong-password" },
      });
      expect(result.status).toBe(201);
    }
    const blocked = await callJson("/api/auth/signup", {
      headers: fromIp(ip),
      body: { email: uniqueEmail("bulk"), password: "a-strong-password" },
    });
    expect(blocked).toMatchObject({ status: 429, body: { error: "rate_limited" } });
  });

  it("limits magic-link requests per IP, across different addresses", async () => {
    const ip = `links-${crypto.randomUUID()}`;
    for (let i = 0; i < IP_LIMITS.magicLink.limit; i++) {
      const result = await call("/api/auth/magic-link", { headers: fromIp(ip), body: { email: uniqueEmail("ml") } });
      expect(result.status).toBe(202);
    }
    const blocked = await callJson("/api/auth/magic-link", {
      headers: fromIp(ip),
      body: { email: uniqueEmail("ml") },
    });
    expect(blocked).toMatchObject({ status: 429, body: { error: "rate_limited" } });
  });
});

describe("daily email cap", () => {
  it("stops sending once the day's quota is used, without creating a link", async () => {
    const day = new Date().toISOString().slice(0, 10);
    await sql(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = excluded.count`,
      `mail:${day}`,
      Math.floor(Date.now() / 1000),
      DEFAULT_MAIL_DAILY_LIMIT
    );
    const email = uniqueEmail("quota");
    const result = await callJson("/api/auth/magic-link", { body: { email } });
    expect(result).toMatchObject({ status: 503, body: { error: "email_quota_exhausted" } });
    expect(await sql("SELECT 1 FROM magic_links WHERE email = ?", email)).toEqual([]);
    expect(await authStub(env).capturedMail(email)).toEqual([]);
    await sql("DELETE FROM rate_limits WHERE key = ?", `mail:${day}`);
  });
});

describe("daily cleanup alarm", () => {
  it("removes expired and long-revoked sessions, stale lock-outs and old counters, then reschedules", async () => {
    const t = Math.floor(Date.now() / 1000);
    const userId = crypto.randomUUID();
    await sql(
      "INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, 'Cleanup', ?)",
      userId,
      uniqueEmail("cleanup"),
      t
    );
    const session = (id: string, expiresAt: number, revokedAt: number | null) =>
      sql(
        "INSERT INTO sessions (id, user_id, method, created_at, expires_at, revoked_at) VALUES (?, ?, 'password', ?, ?, ?)",
        id,
        userId,
        t - 100,
        expiresAt,
        revokedAt
      );
    await session("expired-session", t - 1, null);
    await session("old-revoked-session", t + 1000, t - 8 * 24 * 60 * 60);
    await session("recently-revoked-session", t + 1000, t - 60);
    await session("live-session", t + 1000, null);
    await sql(
      "INSERT INTO login_failures (email, failures, window_start, locked_until) VALUES ('stale@example.com', 3, ?, 0)",
      t - 2 * 60 * 60
    );
    await sql("INSERT INTO rate_limits (key, window_start, count) VALUES ('ip:login:old', ?, 5)", t - 2 * 24 * 60 * 60);

    expect(await runDurableObjectAlarm(authStub(env))).toBe(true);

    const ids = (await sql("SELECT id FROM sessions WHERE user_id = ? ORDER BY id", userId)).map((row) => row.id);
    expect(ids).toEqual(["live-session", "recently-revoked-session"]);
    expect(await sql("SELECT 1 FROM login_failures WHERE email = 'stale@example.com'")).toEqual([]);
    expect(await sql("SELECT 1 FROM rate_limits WHERE key = 'ip:login:old'")).toEqual([]);
    const nextAlarm = await runInDurableObject(authStub(env), (_instance, state) => state.storage.getAlarm());
    expect(nextAlarm).toBeGreaterThan(Date.now());
  });
});
