// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import { defaultDeps, sendAlert } from "../ops/alerts";
import {
  authBackupKey,
  exportDatabase,
  loadBackup,
  readMeta,
  restoreDatabase,
  storeBackup,
  utcDay,
  writeMeta,
} from "../ops/backup";
import { R2_CEILINGS, type TR2WriteKind } from "../r2";
import { fail, migrate, ok, type TResult } from "../sql";
import { seal, unseal } from "../seal";
import { googleEnabled, refreshAccessToken } from "./google";
import { createMailer, MailNotConfiguredError, type TMail, type TMailer } from "./mailer";
import { DEFAULT_PBKDF2_ITERATIONS, hashPassword, isAcceptablePassword, needsRehash, verifyPassword } from "./password";
import { AUTH_MIGRATIONS } from "./schema";
import { randomToken, sha256Hex } from "./tokens";

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MAGIC_LINK_TTL_SECONDS = 15 * 60;
/** Magic links issued per email address per window. */
export const MAGIC_LINK_LIMIT = 5;
export const MAGIC_LINK_WINDOW_SECONDS = 15 * 60;
/** Failed password attempts per email address before a temporary lock. */
export const LOGIN_FAILURE_LIMIT = 10;
export const LOGIN_LOCK_SECONDS = 15 * 60;
/** A magic-link session may set a password without the current one for this long. */
export const FRESH_SESSION_SECONDS = 15 * 60;

/**
 * Per-client-IP limits, checked before any password hashing so that spraying many addresses
 * cannot tie up this single global object. Fixed windows: simple, and precise enough for abuse.
 */
export const IP_LIMITS = {
  login: { limit: 30, windowSeconds: 15 * 60 },
  signup: { limit: 10, windowSeconds: 60 * 60 },
  magicLink: { limit: 10, windowSeconds: 15 * 60 },
} as const;
/** Default daily cap on outgoing email (Resend's free tier allows 100 a day). */
export const DEFAULT_MAIL_DAILY_LIMIT = 90;
export const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** Revoked sessions are kept this long for audit before cleanup. */
const REVOKED_SESSION_RETENTION_SECONDS = 7 * 24 * 60 * 60;

export type TUser = {
  id: string;
  email: string;
  displayName: string;
  isInstanceAdmin: boolean;
  hasPassword: boolean;
  /** The person's own uploaded images (/api/users/images/...), or "". */
  avatarUrl: string;
  coverUrl: string;
};
export type TSession = {
  id: string;
  userId: string;
  method: "password" | "magic_link" | "google";
  createdAt: number;
  expiresAt: number;
};
export type TWorkspaceRef = { id: string; slug: string; name: string };
export type TWorkspaceListItem = TWorkspaceRef & { role: number; logoUrl: string };

type TUserRow = {
  id: string;
  email: string;
  display_name: string;
  password_hash: string | null;
  is_instance_admin: number;
  avatar_url: string;
  cover_url: string;
};

const now = () => Math.floor(Date.now() / 1000);

/** The kinds of email notification a person can turn off (Plane's names). */
export const EMAIL_KINDS = ["property_change", "state_change", "comment", "mention", "issue_completed"] as const;
export type TEmailKind = (typeof EMAIL_KINDS)[number];
export type TEmailPreferences = Record<TEmailKind, boolean>;

export type TInvitation = {
  id: string;
  workspaceId: string;
  email: string;
  role: number;
  invitedBy: string;
  createdAt: number;
};
type TInvitationRow = {
  id: string;
  workspace_id: string;
  email: string;
  role: number;
  invited_by: string;
  created_at: number;
};
const toInvitation = (row: TInvitationRow): TInvitation => ({
  id: row.id,
  workspaceId: row.workspace_id,
  email: row.email,
  role: row.role,
  invitedBy: row.invited_by,
  createdAt: row.created_at,
});
/** A person's own data: at most this many keys, each value at most this long. */
const MAX_USER_DATA_KEYS = 300;
const MAX_USER_DATA_CHARS = 200_000;
const MAX_PENDING_INVITATIONS = 100;

/** Personal API tokens start with this, so a request can tell them from session tokens. */
export const API_TOKEN_PREFIX = "qq_";
export const API_TOKEN_LIMIT = 50;
/** Each workspace is its own Durable Object, and the free plan's storage is shared by all of them. */
export const MAX_OWNED_WORKSPACES = 10;

type TApiTokenRow = {
  id: string;
  user_id: string;
  label: string;
  description: string;
  created_at: number;
  expires_at: number | null;
  last_used_at: number | null;
};

export type TApiToken = {
  id: string;
  userId: string;
  label: string;
  description: string;
  createdAt: number;
  expiresAt: number | null;
  lastUsedAt: number | null;
};

const toApiToken = (row: TApiTokenRow): TApiToken => ({
  id: row.id,
  userId: row.user_id,
  label: row.label,
  description: row.description,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  lastUsedAt: row.last_used_at,
});

const toUser = (row: TUserRow): TUser => ({
  id: row.id,
  email: row.email,
  displayName: row.display_name,
  isInstanceAdmin: row.is_instance_admin === 1,
  hasPassword: row.password_hash !== null,
  avatarUrl: row.avatar_url ?? "",
  coverUrl: row.cover_url ?? "",
});

const displayNameFromEmail = (email: string) => email.split("@")[0]!.slice(0, 64);

/**
 * The single global auth Durable Object (addressed by name "global").
 * Holds users, sessions, magic links and the workspace registry/membership index.
 * Password hashing runs here: a Durable Object invocation has a far larger CPU allowance than
 * the request-routing Worker.
 */
export class AuthDO extends DurableObject<Env> {
  private readonly sql: SqlStorage;
  private readonly mailer: TMailer;
  private readonly schemaVersion: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.schemaVersion = migrate(ctx.storage, AUTH_MIGRATIONS);
    // Listed addresses are instance admins (an addition: it never removes admin from anyone).
    for (const email of this.listedAdmins()) {
      this.sql.exec("UPDATE users SET is_instance_admin = 1 WHERE email = ?", email);
    }
    this.mailer = createMailer(
      env,
      (mail) => this.capture(mail),
      fetch,
      () => this.gmailAccess()
    );
    // Housekeeping runs once a day; schedule it the first time the object wakes.
    void ctx.blockConcurrencyWhile(async () => {
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + CLEANUP_INTERVAL_MS);
    });
  }

  /** Daily cleanup: expired or long-revoked sessions, stale lock-out rows, old counters. */
  override async alarm() {
    this.cleanup();
    await this.ctx.storage.setAlarm(Date.now() + CLEANUP_INTERVAL_MS);
    await this.dailyBackup();
  }

  // ---------------------------------------------------------------- backups (rule 4)

  private async dailyBackup() {
    const day = utcDay(new Date());
    if (readMeta(this.sql, "last_backup_day") === day) return;
    try {
      await this.writeBackup(day);
    } catch (error) {
      console.error("auth backup failed", error);
      await sendAlert(
        this.env,
        "export-failed-auth",
        "Nightly export failed",
        `The daily export of the account database (users, sessions, workspace list) failed: ${String(error)}. It is retried tomorrow.`,
        defaultDeps()
      ).catch((alertError) => console.error("alert failed", alertError));
    }
  }

  /** Exports users, sessions and the workspace registry to backups/auth/<day>.json.gz. */
  async writeBackup(day = utcDay(new Date())) {
    const backup = exportDatabase(this.sql, { kind: "auth", id: "global", schemaVersion: this.schemaVersion });
    const written = await storeBackup(this.env.FILES, authBackupKey(day), backup, (bytes) =>
      this.reserveR2Write(bytes, "backup")
    );
    writeMeta(this.sql, "last_backup_day", day);
    return written;
  }

  /**
   * Counts a write to the bucket against the free-plan ceilings; false means refuse it. Every
   * upload and backup asks here first. Deletions are not counted: recountR2 resets stored
   * bytes from the bucket itself once a day.
   */
  reserveR2Write(bytes: number, kind: TR2WriteKind, month = new Date().toISOString().slice(0, 7)): boolean {
    const usage = this.sql
      .exec<{ stored_bytes: number; month: string; writes: number }>("SELECT stored_bytes, month, writes FROM r2_usage")
      .toArray()[0] ?? { stored_bytes: 0, month, writes: 0 };
    const writes = usage.month === month ? usage.writes : 0;
    const ceiling = R2_CEILINGS[kind];
    if (usage.stored_bytes + bytes > ceiling.bytes || writes + 1 > ceiling.writesPerMonth) return false;
    this.sql.exec(
      "INSERT INTO r2_usage (id, stored_bytes, month, writes) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET stored_bytes = excluded.stored_bytes, month = excluded.month, writes = excluded.writes",
      usage.stored_bytes + bytes,
      month,
      writes + 1
    );
    return true;
  }

  /** The bucket's real size, from the daily recount. */
  setR2StoredBytes(bytes: number) {
    this.sql.exec(
      "INSERT INTO r2_usage (id, stored_bytes, month, writes) VALUES (1, ?, '', 0) ON CONFLICT(id) DO UPDATE SET stored_bytes = excluded.stored_bytes",
      bytes
    );
  }

  /**
   * Restores the account database from an export. Every session is then ended: sessions in
   * the export may have been revoked since, so everyone signs in again.
   */
  async restoreBackup(
    key: string
  ): Promise<TResult<{ expected: Record<string, number>; actual: Record<string, number> }>> {
    const backup = await loadBackup(this.env.FILES, key);
    if (!backup) return fail(404, "backup_not_found");
    if (backup.kind !== "auth") return fail(400, "not_an_auth_backup");
    if (backup.schemaVersion > this.schemaVersion) return fail(409, "backup_newer_than_code");
    const actual = restoreDatabase(this.ctx.storage, backup);
    this.sql.exec("DELETE FROM sessions");
    return ok({ expected: backup.counts, actual });
  }

  /** Every workspace (id and slug), for the restore test. */
  async listAllWorkspaces(): Promise<{ id: string; slug: string }[]> {
    return this.sql.exec<{ id: string; slug: string }>("SELECT id, slug FROM workspaces ORDER BY id").toArray();
  }

  cleanup(nowSeconds = now()) {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        "DELETE FROM sessions WHERE expires_at < ? OR revoked_at < ?",
        nowSeconds,
        nowSeconds - REVOKED_SESSION_RETENTION_SECONDS
      );
      this.sql.exec(
        "DELETE FROM login_failures WHERE locked_until < ? AND window_start < ?",
        nowSeconds,
        nowSeconds - LOGIN_LOCK_SECONDS
      );
      this.sql.exec("DELETE FROM magic_links WHERE expires_at < ?", nowSeconds);
      // The longest window is one day.
      this.sql.exec("DELETE FROM rate_limits WHERE window_start < ?", nowSeconds - 24 * 60 * 60);
    });
  }

  /**
   * Counts one event against `key` in a fixed window. Returns false once the limit is reached
   * (the rejected attempt is not counted).
   */
  private allow(key: string, limit: number, windowSeconds: number): boolean {
    const t = now();
    const row = this.sql
      .exec<{ window_start: number; count: number }>("SELECT window_start, count FROM rate_limits WHERE key = ?", key)
      .toArray()[0];
    if (row && t - row.window_start < windowSeconds) {
      if (row.count >= limit) return false;
      this.sql.exec("UPDATE rate_limits SET count = count + 1 WHERE key = ?", key);
      return true;
    }
    this.sql.exec(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1`,
      key,
      t
    );
    return true;
  }

  private allowIp(kind: keyof typeof IP_LIMITS, clientIp: string | undefined) {
    const { limit, windowSeconds } = IP_LIMITS[kind];
    return this.allow(`ip:${kind}:${clientIp || "unknown"}`, limit, windowSeconds);
  }

  private get mailDailyLimit() {
    const configured = Number(this.env.MAIL_DAILY_LIMIT);
    return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_MAIL_DAILY_LIMIT;
  }

  private get iterations() {
    const configured = Number(this.env.PASSWORD_ITERATIONS);
    return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_PBKDF2_ITERATIONS;
  }

  private userByEmail(email: string) {
    return this.sql.exec<TUserRow>("SELECT * FROM users WHERE email = ?", email).toArray()[0];
  }

  private userById(id: string) {
    return this.sql.exec<TUserRow>("SELECT * FROM users WHERE id = ?", id).toArray()[0];
  }

  /** INSTANCE_ADMIN_EMAILS, normalised. */
  private listedAdmins() {
    return (this.env.INSTANCE_ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
  }

  private insertUser(email: string, displayName: string, passwordHash: string | null): TUserRow {
    const isFirstUser = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM users").one().n === 0;
    const listed = this.listedAdmins().includes(email);
    const row: TUserRow = {
      id: crypto.randomUUID(),
      email,
      display_name: displayName,
      password_hash: passwordHash,
      // The first account on a fresh instance administers it (same as Plane's instance setup).
      // A listed address administers it too (INSTANCE_ADMIN_EMAILS).
      is_instance_admin: isFirstUser || listed ? 1 : 0,
      avatar_url: "",
      cover_url: "",
    };
    this.sql.exec(
      "INSERT INTO users (id, email, display_name, password_hash, is_instance_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      row.id,
      row.email,
      row.display_name,
      row.password_hash,
      row.is_instance_admin,
      now()
    );
    return row;
  }

  private createSession(userId: string, method: TSession["method"]): TSession {
    const createdAt = now();
    const session: TSession = {
      id: randomToken(18),
      userId,
      method,
      createdAt,
      expiresAt: createdAt + SESSION_TTL_SECONDS,
    };
    this.sql.exec(
      "INSERT INTO sessions (id, user_id, method, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      session.id,
      userId,
      method,
      session.createdAt,
      session.expiresAt
    );
    return session;
  }

  private capture(mail: TMail) {
    this.sql.exec(
      "INSERT INTO outbox (recipient, subject, body, created_at) VALUES (?, ?, ?, ?)",
      mail.to,
      mail.subject,
      mail.text,
      now()
    );
  }

  // ---------------------------------------------------------------- sign-up and password login

  async signup(input: {
    email: string;
    password: string;
    displayName?: string;
    allowSignup: boolean;
    clientIp?: string;
  }): Promise<TResult<{ user: TUser; session: TSession }>> {
    if (!input.allowSignup && !this.invited(input.email)) return fail(403, "signup_disabled");
    if (!this.allowIp("signup", input.clientIp)) return fail(429, "rate_limited");
    if (!isAcceptablePassword(input.password)) return fail(400, "weak_password");
    if (this.userByEmail(input.email)) return fail(409, "email_taken");
    const hash = await hashPassword(input.password, this.iterations);
    // Re-check after the await: another request may have created the account meanwhile.
    if (this.userByEmail(input.email)) return fail(409, "email_taken");
    const displayName = input.displayName?.trim().slice(0, 64) || displayNameFromEmail(input.email);
    const row = this.insertUser(input.email, displayName, hash);
    return ok({ user: toUser(row), session: this.createSession(row.id, "password") });
  }

  async login(input: {
    email: string;
    password: string;
    clientIp?: string;
  }): Promise<TResult<{ user: TUser; session: TSession }>> {
    // Before any hashing: a spray across many addresses must not cost CPU here.
    if (!this.allowIp("login", input.clientIp)) return fail(429, "rate_limited");
    const t = now();
    const failures = this.sql
      .exec<{ failures: number; window_start: number; locked_until: number }>(
        "SELECT failures, window_start, locked_until FROM login_failures WHERE email = ?",
        input.email
      )
      .toArray()[0];
    if (failures && failures.locked_until > t) return fail(429, "too_many_attempts");

    const row = this.userByEmail(input.email);
    // Unknown address: still spend the hashing time so response timing does not reveal accounts.
    const result = row
      ? await verifyPassword(input.password, row.password_hash)
      : await this.dummyVerify(input.password);

    if (result === "valid" && row) {
      this.sql.exec("DELETE FROM login_failures WHERE email = ?", input.email);
      if (row.password_hash && needsRehash(row.password_hash, this.iterations)) {
        const upgraded = await hashPassword(input.password, this.iterations);
        this.sql.exec("UPDATE users SET password_hash = ? WHERE id = ?", upgraded, row.id);
      }
      return ok({ user: toUser(row), session: this.createSession(row.id, "password") });
    }
    if (result === "unsupported" && row) {
      // A hash we cannot check here (another algorithm, or an iteration count the runtime refuses).
      return fail(409, "password_reset_required");
    }

    const windowExpired = !failures || t - failures.window_start > LOGIN_LOCK_SECONDS;
    const count = windowExpired ? 1 : failures.failures + 1;
    const lockedUntil = count >= LOGIN_FAILURE_LIMIT ? t + LOGIN_LOCK_SECONDS : 0;
    this.sql.exec(
      `INSERT INTO login_failures (email, failures, window_start, locked_until) VALUES (?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET failures = excluded.failures, window_start = excluded.window_start,
       locked_until = excluded.locked_until`,
      input.email,
      count,
      windowExpired ? t : failures.window_start,
      lockedUntil
    );
    return fail(401, "invalid_credentials");
  }

  private async dummyVerify(password: string) {
    await hashPassword(password, this.iterations);
    return "invalid" as const;
  }

  async setPassword(input: {
    sessionId: string;
    currentPassword?: string;
    newPassword: string;
  }): Promise<TResult<null>> {
    const session = this.activeSession(input.sessionId);
    if (!session) return fail(401, "unauthenticated");
    const row = this.userById(session.userId);
    if (!row) return fail(401, "unauthenticated");
    if (!isAcceptablePassword(input.newPassword)) return fail(400, "weak_password");
    const freshMagicLink = session.method === "magic_link" && now() - session.createdAt <= FRESH_SESSION_SECONDS;
    if (row.password_hash && !freshMagicLink) {
      const check = await verifyPassword(input.currentPassword ?? "", row.password_hash);
      if (check !== "valid") return fail(403, "current_password_required");
    }
    const hash = await hashPassword(input.newPassword, this.iterations);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("UPDATE users SET password_hash = ? WHERE id = ?", hash, row.id);
      // Changing the password signs out every other session.
      this.sql.exec(
        "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL",
        now(),
        row.id,
        session.id
      );
    });
    return ok(null);
  }

  // ---------------------------------------------------------------- magic links

  /**
   * Sends a sign-in link. Always reports success for unknown addresses (no account enumeration);
   * creates the account on first use only when sign-up is allowed.
   */
  async requestMagicLink(input: {
    email: string;
    appOrigin: string;
    allowSignup: boolean;
    clientIp?: string;
  }): Promise<TResult<null>> {
    if (!this.allowIp("magicLink", input.clientIp)) return fail(429, "rate_limited");
    const t = now();
    const recent = this.sql
      .exec<{ n: number }>(
        "SELECT count(*) AS n FROM magic_links WHERE email = ? AND created_at > ?",
        input.email,
        t - MAGIC_LINK_WINDOW_SECONDS
      )
      .one().n;
    if (recent >= MAGIC_LINK_LIMIT) return fail(429, "too_many_requests");

    const exists = Boolean(this.userByEmail(input.email));
    if (!exists && !input.allowSignup && !this.invited(input.email)) return ok(null);

    // Protect the email provider's daily quota (and the sending domain's reputation).
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (!this.allow(`mail:${day}`, this.mailDailyLimit, 24 * 60 * 60)) return fail(503, "email_quota_exhausted");

    const token = randomToken(32);
    this.sql.exec(
      "INSERT INTO magic_links (token_hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)",
      await sha256Hex(token),
      input.email,
      t,
      t + MAGIC_LINK_TTL_SECONDS
    );
    // Housekeeping: expired links are useless; keep the table small.
    this.sql.exec("DELETE FROM magic_links WHERE expires_at < ?", t - MAGIC_LINK_WINDOW_SECONDS);

    const link = `${new URL(input.appOrigin).origin}/auth/magic-link?token=${encodeURIComponent(token)}`;
    try {
      await this.mailer({
        to: input.email,
        subject: "Your Qwertyqas sign-in link",
        text: `Sign in to Qwertyqas:\n\n${link}\n\nThis link works once and expires in 15 minutes. If you did not ask for it, ignore this email.`,
      });
    } catch (error) {
      if (error instanceof MailNotConfiguredError) return fail(503, "email_not_configured");
      throw error;
    }
    return ok(null);
  }

  async verifyMagicLink(input: {
    token: string;
    allowSignup: boolean;
  }): Promise<TResult<{ user: TUser; session: TSession; created: boolean }>> {
    const t = now();
    const tokenHash = await sha256Hex(input.token);
    const link = this.sql
      .exec<{ email: string; expires_at: number; used_at: number | null }>(
        "SELECT email, expires_at, used_at FROM magic_links WHERE token_hash = ?",
        tokenHash
      )
      .toArray()[0];
    if (!link || link.used_at !== null || link.expires_at < t) return fail(400, "invalid_or_expired_link");

    return this.ctx.storage.transactionSync(() => {
      this.sql.exec("UPDATE magic_links SET used_at = ? WHERE token_hash = ?", t, tokenHash);
      let row = this.userByEmail(link.email);
      let created = false;
      if (!row) {
        if (!input.allowSignup && !this.invited(link.email)) return fail(403, "signup_disabled");
        row = this.insertUser(link.email, displayNameFromEmail(link.email), null);
        created = true;
      }
      // Proving control of the inbox clears a password lock-out.
      this.sql.exec("DELETE FROM login_failures WHERE email = ?", link.email);
      return ok({ user: toUser(row), session: this.createSession(row.id, "magic_link"), created });
    });
  }

  // ---------------------------------------------------------------- Google

  /**
   * "Continue with Google": Google has verified the address, so the person signs in to the account
   * with that email, or gets a new one when sign-up is allowed. Like a magic link, it proves control
   * of the inbox, so it clears a password lock-out.
   */
  async signInWithGoogle(input: {
    email: string;
    name: string;
    allowSignup: boolean;
    clientIp?: string;
  }): Promise<TResult<{ user: TUser; session: TSession; created: boolean }>> {
    let row = this.userByEmail(input.email);
    let created = false;
    if (!row) {
      if (!input.allowSignup && !this.invited(input.email)) return fail(403, "signup_disabled");
      if (!this.allowIp("signup", input.clientIp)) return fail(429, "rate_limited");
      row = this.insertUser(input.email, input.name.trim().slice(0, 80) || displayNameFromEmail(input.email), null);
      created = true;
    }
    this.sql.exec("DELETE FROM login_failures WHERE email = ?", input.email);
    return ok({ user: toUser(row), session: this.createSession(row.id, "google"), created });
  }

  /** Connects the Gmail account app email is sent from. Instance admins only. */
  async setGmailSender(actorId: string, email: string, refreshToken: string): Promise<TResult<null>> {
    if (this.userById(actorId)?.is_instance_admin !== 1) return fail(403, "instance_admin_required");
    this.sql.exec(
      `INSERT INTO gmail_sender (id, email, refresh_token, connected_by, connected_at) VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET email = excluded.email, refresh_token = excluded.refresh_token,
       connected_by = excluded.connected_by, connected_at = excluded.connected_at`,
      email,
      await seal(this.env.SESSION_SECRET, "gmail-refresh:v1", email, refreshToken),
      actorId,
      now()
    );
    return ok(null);
  }

  async gmailSenderEmail(): Promise<string | null> {
    return this.sql.exec<{ email: string }>("SELECT email FROM gmail_sender WHERE id = 1").toArray()[0]?.email ?? null;
  }

  private async gmailAccess() {
    const row = this.sql
      .exec<{ email: string; refresh_token: string }>("SELECT email, refresh_token FROM gmail_sender WHERE id = 1")
      .toArray()[0];
    if (!row || !googleEnabled(this.env)) return null;
    const refreshToken = await unseal(this.env.SESSION_SECRET, "gmail-refresh:v1", row.email, row.refresh_token);
    const accessToken = await refreshAccessToken(
      { GOOGLE_CLIENT_ID: this.env.GOOGLE_CLIENT_ID!, GOOGLE_CLIENT_SECRET: this.env.GOOGLE_CLIENT_SECRET! },
      refreshToken
    );
    return { email: row.email, accessToken };
  }

  // ---------------------------------------------------------------- personal data

  /** One person's own JSON value under a key (quick links, stickies, drafts, recents), or null. */
  async getUserData(userId: string, key: string): Promise<string | null> {
    return (
      this.sql
        .exec<{ value: string }>("SELECT value FROM user_data WHERE user_id = ? AND key = ?", userId, key)
        .toArray()[0]?.value ?? null
    );
  }

  async setUserData(userId: string, key: string, value: string): Promise<TResult<null>> {
    if (!/^[a-z0-9:_-]{1,100}$/.test(key)) return fail(400, "invalid_key");
    if (value.length > MAX_USER_DATA_CHARS) return fail(413, "too_large");
    const exists = this.sql.exec("SELECT 1 FROM user_data WHERE user_id = ? AND key = ?", userId, key).toArray();
    const count = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM user_data WHERE user_id = ?", userId).one().n;
    if (exists.length === 0 && count >= MAX_USER_DATA_KEYS) return fail(400, "too_many_keys");
    this.sql.exec(
      `INSERT INTO user_data (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      userId,
      key,
      value,
      now()
    );
    return ok(null);
  }

  /** Changes a person's name; returns the workspaces whose member lists should follow. */
  async renameUser(userId: string, displayName: string): Promise<TResult<{ user: TUser; workspaceIds: string[] }>> {
    const name = displayName.trim();
    if (name.length < 1 || name.length > 80) return fail(400, "invalid_name");
    this.sql.exec("UPDATE users SET display_name = ? WHERE id = ?", name, userId);
    const row = this.userById(userId);
    if (!row) return fail(404, "not_found");
    const workspaceIds = (await this.listWorkspaces(userId)).map((w) => w.id);
    return ok({ user: toUser(row), workspaceIds });
  }

  // ---------------------------------------------------------------- invitations

  private invited(email: string) {
    return this.sql.exec("SELECT 1 FROM invitations WHERE email = ?", email).toArray().length > 0;
  }

  /**
   * Invites an address with no account yet, and emails it. The workspace object has already
   * checked the inviter is an admin. Inviting the same address again updates the role and resends.
   */
  async createInvitation(input: {
    workspace: TWorkspaceRef;
    email: string;
    role: number;
    invitedBy: string;
    appOrigin: string;
  }): Promise<TResult<TInvitation>> {
    if (![5, 15, 20].includes(input.role)) return fail(400, "invalid_role");
    if (this.userByEmail(input.email)) return fail(409, "has_account");
    const pending = this.sql
      .exec<{ n: number }>("SELECT count(*) AS n FROM invitations WHERE workspace_id = ?", input.workspace.id)
      .one().n;
    if (pending >= MAX_PENDING_INVITATIONS) return fail(400, "too_many_invitations");
    const t = now();
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (!this.allow(`mail:${day}`, this.mailDailyLimit, 24 * 60 * 60)) return fail(503, "email_quota_exhausted");
    this.sql.exec(
      `INSERT INTO invitations (id, workspace_id, email, role, invited_by, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, email) DO UPDATE SET role = excluded.role, invited_by = excluded.invited_by, created_at = excluded.created_at`,
      crypto.randomUUID(),
      input.workspace.id,
      input.email,
      input.role,
      input.invitedBy,
      t
    );
    const inviter = this.userById(input.invitedBy)?.display_name ?? "Someone";
    const site = new URL(input.appOrigin).origin;
    try {
      await this.mailer({
        to: input.email,
        subject: `${inviter} invited you to ${input.workspace.name} on Qwertyqas`,
        text:
          `${inviter} invited you to join the workspace "${input.workspace.name}" on Qwertyqas.\n\n` +
          `Open ${site} and choose "Continue with Google" with this address (${input.email}), or sign up with it. ` +
          `You will be added to the workspace as soon as you are in.\n\nIf you were not expecting this, ignore this email.`,
      });
    } catch (error) {
      if (!(error instanceof MailNotConfiguredError)) console.error("invitation email failed", error);
    }
    return ok(this.invitationRows(input.workspace.id).find((i) => i.email === input.email)!);
  }

  async listInvitations(workspaceId: string): Promise<TInvitation[]> {
    return this.invitationRows(workspaceId);
  }

  /** Changes the role a waiting invitation will join with (index.ts checks the admin). */
  async updateInvitationRole(workspaceId: string, invitationId: string, role: unknown): Promise<TResult<null>> {
    if (role !== 5 && role !== 15 && role !== 20) return fail(400, "invalid_role");
    const changed = this.sql
      .exec(
        "UPDATE invitations SET role = ? WHERE workspace_id = ? AND id = ? RETURNING id",
        role,
        workspaceId,
        invitationId
      )
      .toArray().length;
    return changed > 0 ? ok(null) : fail(404, "not_found");
  }

  async deleteInvitation(workspaceId: string, invitationId: string): Promise<boolean> {
    return (
      this.sql
        .exec("DELETE FROM invitations WHERE workspace_id = ? AND id = ? RETURNING id", workspaceId, invitationId)
        .toArray().length > 0
    );
  }

  /** The invitations waiting for this address, removed as they are handed over to be accepted. */
  async takeInvitations(email: string): Promise<TInvitation[]> {
    return this.sql
      .exec<TInvitationRow>(
        "DELETE FROM invitations WHERE email = ? RETURNING id, workspace_id, email, role, invited_by, created_at",
        email
      )
      .toArray()
      .map(toInvitation);
  }

  private invitationRows(workspaceId: string) {
    return this.sql
      .exec<TInvitationRow>(
        "SELECT id, workspace_id, email, role, invited_by, created_at FROM invitations WHERE workspace_id = ? ORDER BY created_at",
        workspaceId
      )
      .toArray()
      .map(toInvitation);
  }

  // ---------------------------------------------------------------- sessions

  private activeSession(sessionId: string): TSession | undefined {
    const row = this.sql
      .exec<{ id: string; user_id: string; method: TSession["method"]; created_at: number; expires_at: number }>(
        "SELECT id, user_id, method, created_at, expires_at FROM sessions WHERE id = ? AND revoked_at IS NULL AND expires_at > ?",
        sessionId,
        now()
      )
      .toArray()[0];
    return row
      ? { id: row.id, userId: row.user_id, method: row.method, createdAt: row.created_at, expiresAt: row.expires_at }
      : undefined;
  }

  /** Returns the session and its user if the session is still valid (not expired, not revoked). */
  async getSession(sessionId: string): Promise<{ session: TSession; user: TUser } | null> {
    const session = this.activeSession(sessionId);
    if (!session) return null;
    const row = this.userById(session.userId);
    return row ? { session, user: toUser(row) } : null;
  }

  async logout(sessionId: string): Promise<void> {
    this.sql.exec("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", now(), sessionId);
  }

  // ---------------------------------------------------------------- personal API tokens

  async listApiTokens(userId: string): Promise<TApiToken[]> {
    return this.sql
      .exec<TApiTokenRow>("SELECT * FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC, id", userId)
      .toArray()
      .map(toApiToken);
  }

  /** Makes a token and returns it once, in full; only its hash is kept. */
  async createApiToken(
    userId: string,
    input: { label: string; description: string; expiresAt: number | null }
  ): Promise<TResult<TApiToken & { token: string }>> {
    if (!this.userById(userId)) return fail(401, "unauthenticated");
    if (input.expiresAt !== null && input.expiresAt <= now()) return fail(400, "expiry_in_past");
    const count = this.sql
      .exec<{ n: number }>("SELECT count(*) AS n FROM api_tokens WHERE user_id = ?", userId)
      .one().n;
    if (count >= API_TOKEN_LIMIT) return fail(400, "too_many_api_tokens");
    const token = `${API_TOKEN_PREFIX}${randomToken()}`;
    const row: TApiTokenRow = {
      id: crypto.randomUUID(),
      user_id: userId,
      label: input.label,
      description: input.description,
      created_at: now(),
      expires_at: input.expiresAt,
      last_used_at: null,
    };
    this.sql.exec(
      `INSERT INTO api_tokens (id, user_id, token_hash, label, description, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      row.id,
      userId,
      await sha256Hex(token),
      row.label,
      row.description,
      row.created_at,
      row.expires_at
    );
    return ok({ ...toApiToken(row), token });
  }

  async deleteApiToken(userId: string, tokenId: string): Promise<boolean> {
    return this.sql.exec("DELETE FROM api_tokens WHERE id = ? AND user_id = ?", tokenId, userId).rowsWritten > 0;
  }

  // ---------------------------------------------------------------- email notifications

  async emailPreferences(userId: string): Promise<TEmailPreferences> {
    const row = this.sql
      .exec<Record<TEmailKind, number>>(
        `SELECT ${EMAIL_KINDS.join(", ")} FROM email_preferences WHERE user_id = ?`,
        userId
      )
      .toArray()[0];
    return Object.fromEntries(EMAIL_KINDS.map((kind) => [kind, row ? row[kind] === 1 : true])) as TEmailPreferences;
  }

  async setEmailPreferences(userId: string, changes: Partial<TEmailPreferences>): Promise<TEmailPreferences> {
    const next = { ...(await this.emailPreferences(userId)) };
    for (const kind of EMAIL_KINDS) if (typeof changes[kind] === "boolean") next[kind] = changes[kind];
    this.sql.exec(
      `INSERT INTO email_preferences (user_id, ${EMAIL_KINDS.join(", ")}) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET ${EMAIL_KINDS.map((kind) => `${kind} = excluded.${kind}`).join(", ")}`,
      userId,
      ...EMAIL_KINDS.map((kind) => (next[kind] ? 1 : 0))
    );
    return next;
  }

  /**
   * Emails each person the changes they have not read, keeping only the kinds they want. Digests
   * may use half the daily email cap, so sign-in links always have room. Returns how many were sent.
   */
  async sendNotificationDigests(input: {
    workspaceName: string;
    link: string;
    digests: { userId: string; items: { kind: TEmailKind; line: string }[] }[];
  }): Promise<number> {
    const day = new Date().toISOString().slice(0, 10);
    const digestLimit = Math.floor(this.mailDailyLimit / 2);
    let sent = 0;
    for (const digest of input.digests) {
      const user = this.userById(digest.userId);
      if (!user) continue;
      // oxlint-disable-next-line no-await-in-loop -- one at a time, so the daily cap is counted in order
      const wanted = await this.emailPreferences(digest.userId);
      const lines = digest.items.filter((item) => wanted[item.kind]).map((item) => `- ${item.line}`);
      if (lines.length === 0) continue;
      if (!this.allow(`digest:${day}`, digestLimit, 24 * 60 * 60)) break;
      if (!this.allow(`mail:${day}`, this.mailDailyLimit, 24 * 60 * 60)) break;
      const count = lines.length === 1 ? "1 update" : `${lines.length} updates`;
      try {
        // oxlint-disable-next-line no-await-in-loop -- one at a time, so the daily cap is counted in order
        await this.mailer({
          to: user.email,
          subject: `${count} in ${input.workspaceName}`,
          text: `${lines.join("\n")}\n\nOpen ${input.workspaceName}: ${input.link}\n\nChoose which emails you get in Settings > Notifications.`,
        });
        sent++;
      } catch (error) {
        // Not configured (no Resend key): in-app notifications still work, so skip quietly.
        if (error instanceof MailNotConfiguredError) return sent;
        throw error;
      }
    }
    return sent;
  }

  /** The owner of an unexpired token, or null. Records when it was last used, once a minute at most. */
  async userForApiToken(token: string): Promise<TUser | null> {
    const row = this.sql
      .exec<{ id: string; user_id: string; expires_at: number | null; last_used_at: number | null }>(
        "SELECT id, user_id, expires_at, last_used_at FROM api_tokens WHERE token_hash = ?",
        await sha256Hex(token)
      )
      .toArray()[0];
    const t = now();
    if (!row || (row.expires_at !== null && row.expires_at <= t)) return null;
    if (row.last_used_at === null || t - row.last_used_at >= 60) {
      this.sql.exec("UPDATE api_tokens SET last_used_at = ? WHERE id = ?", t, row.id);
    }
    const user = this.userById(row.user_id);
    return user ? toUser(user) : null;
  }

  // ---------------------------------------------------------------- users and workspaces

  async findUserByEmail(email: string): Promise<TUser | null> {
    const row = this.userByEmail(email);
    return row ? toUser(row) : null;
  }

  /** Reserves a workspace slug. The caller then initialises the workspace Durable Object. */
  async registerWorkspace(input: { slug: string; name: string; ownerId: string }): Promise<TResult<TWorkspaceRef>> {
    if (!this.userById(input.ownerId)) return fail(401, "unauthenticated");
    if (this.sql.exec("SELECT 1 FROM workspaces WHERE slug = ?", input.slug).toArray().length) {
      return fail(409, "slug_taken");
    }
    const owned = this.sql
      .exec<{ n: number }>("SELECT count(*) AS n FROM workspaces WHERE owner_id = ?", input.ownerId)
      .one().n;
    if (owned >= MAX_OWNED_WORKSPACES) return fail(403, "too_many_workspaces");
    const workspace: TWorkspaceRef = { id: crypto.randomUUID(), slug: input.slug, name: input.name };
    this.sql.exec(
      "INSERT INTO workspaces (id, slug, name, owner_id, created_at) VALUES (?, ?, ?, ?, ?)",
      workspace.id,
      workspace.slug,
      workspace.name,
      input.ownerId,
      now()
    );
    return ok(workspace);
  }

  /**
   * Sets or clears the person's profile picture and cover. Only their own uploaded images are
   * accepted. Returns the images that were replaced, so their files can be removed.
   */
  async setUserImages(
    userId: string,
    images: { avatarUrl?: string; coverUrl?: string }
  ): Promise<TResult<{ user: TUser; workspaceIds: string[]; replaced: string[] }>> {
    const row = this.userById(userId);
    if (!row) return fail(404, "not_found");
    const own = `/api/users/images/${userId}/`;
    const valid = (url: string) => url === "" || (url.startsWith(own) && url.length < 300 && !url.includes(".."));
    const replaced: string[] = [];
    for (const [column, url] of [
      ["avatar_url", images.avatarUrl],
      ["cover_url", images.coverUrl],
    ] as const) {
      if (url === undefined) continue;
      if (!valid(url)) return fail(400, "invalid_image");
      const before = row[column] ?? "";
      if (before === url) continue;
      if (before) replaced.push(before);
      this.sql.exec(`UPDATE users SET ${column} = ? WHERE id = ?`, url, userId);
    }
    const workspaceIds = (await this.listWorkspaces(userId)).map((w) => w.id);
    return ok({ user: toUser(this.userById(userId)!), workspaceIds, replaced });
  }

  /** Sets or clears ("") the workspace logo; index.ts checks the admin and the address. */
  async setWorkspaceLogo(workspaceId: string, logoUrl: string): Promise<void> {
    this.sql.exec("UPDATE workspaces SET logo_url = ? WHERE id = ?", logoUrl, workspaceId);
  }

  /**
   * Deletes an account: sessions, tokens, preferences and personal data go with it (foreign keys),
   * and any unused sign-in links. index.ts has already taken them out of their workspaces.
   */
  async deleteUser(userId: string): Promise<void> {
    const row = this.userById(userId);
    if (!row) return;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM magic_links WHERE email = ?", row.email);
      this.sql.exec("DELETE FROM users WHERE id = ?", userId);
    });
  }

  /** Records where a published project's public page lives (workspace-do.ts publishProject). */
  async registerAnchor(anchor: string, workspaceId: string, projectId: string): Promise<void> {
    this.sql.exec(
      "INSERT INTO public_anchors (anchor, workspace_id, project_id) VALUES (?, ?, ?)",
      anchor,
      workspaceId,
      projectId
    );
  }

  async forgetAnchor(anchor: string): Promise<void> {
    this.sql.exec("DELETE FROM public_anchors WHERE anchor = ?", anchor);
  }

  async resolveAnchor(anchor: string): Promise<string | null> {
    const row = this.sql
      .exec<{ workspace_id: string }>("SELECT workspace_id FROM public_anchors WHERE anchor = ?", anchor)
      .toArray()[0];
    return row?.workspace_id ?? null;
  }

  /**
   * One AI request: at most 20 an hour per person and 120 a day for the whole app, which keeps
   * Workers AI inside its free daily allowance (10,000 neurons; a Llama 4 Scout request of about
   * 800 tokens in and 600 out uses about 66).
   */
  async allowAiCall(userId: string): Promise<boolean> {
    return this.allow(`ai:user:${userId}`, 20, 60 * 60) && this.allow("ai:all", 120, 24 * 60 * 60);
  }

  /** Keeps the registry's name in step with the workspace object's (workspace-do.ts renameWorkspace). */
  async renameWorkspace(workspaceId: string, name: string): Promise<void> {
    this.sql.exec("UPDATE workspaces SET name = ? WHERE id = ?", name, workspaceId);
  }

  /**
   * Forgets a deleted workspace: its slug (so it can be used again), the member index, waiting
   * invitations, and each person's own data for it (keys end in ":<workspace id>").
   */
  async forgetWorkspace(workspaceId: string): Promise<void> {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM invitations WHERE workspace_id = ?", workspaceId);
      this.sql.exec("DELETE FROM user_data WHERE substr(key, -?) = ?", workspaceId.length + 1, `:${workspaceId}`);
      // Cascades to workspace_members.
      this.sql.exec("DELETE FROM workspaces WHERE id = ?", workspaceId);
    });
  }

  /** Removes a slug reservation whose workspace object could not be created. */
  async unregisterWorkspace(workspaceId: string): Promise<void> {
    this.sql.exec("DELETE FROM workspaces WHERE id = ?", workspaceId);
  }

  async resolveWorkspace(slug: string): Promise<TWorkspaceRef | null> {
    return (
      this.sql.exec<TWorkspaceRef>("SELECT id, slug, name FROM workspaces WHERE slug = ?", slug).toArray()[0] ?? null
    );
  }

  async listWorkspaces(userId: string): Promise<TWorkspaceListItem[]> {
    return this.sql
      .exec<TWorkspaceListItem>(
        `SELECT w.id, w.slug, w.name, w.logo_url AS logoUrl, m.role FROM workspace_members m
         JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? ORDER BY w.name`,
        userId
      )
      .toArray();
  }

  /** Called by a workspace Durable Object with its full member list after any change. */
  async replaceWorkspaceMembers(workspaceId: string, members: { userId: string; role: number }[]): Promise<void> {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM workspace_members WHERE workspace_id = ?", workspaceId);
      for (const member of members) {
        this.sql.exec(
          "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, ?)",
          workspaceId,
          member.userId,
          member.role
        );
      }
    });
  }

  // ---------------------------------------------------------------- tests

  /** Messages captured with MAIL_MODE=capture. Returns nothing in any other mode. */
  async capturedMail(recipient: string): Promise<{ subject: string; body: string }[]> {
    if (this.env.MAIL_MODE !== "capture") return [];
    return this.sql
      .exec<{ subject: string; body: string }>(
        "SELECT subject, body FROM outbox WHERE recipient = ? ORDER BY id",
        recipient
      )
      .toArray();
  }
}
