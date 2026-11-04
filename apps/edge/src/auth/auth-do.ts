// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import { fail, migrate, ok, type TResult } from "../sql";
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

export type TUser = { id: string; email: string; displayName: string; isInstanceAdmin: boolean; hasPassword: boolean };
export type TSession = {
  id: string;
  userId: string;
  method: "password" | "magic_link";
  createdAt: number;
  expiresAt: number;
};
export type TWorkspaceRef = { id: string; slug: string; name: string };
export type TWorkspaceListItem = TWorkspaceRef & { role: number };

type TUserRow = {
  id: string;
  email: string;
  display_name: string;
  password_hash: string | null;
  is_instance_admin: number;
};

const now = () => Math.floor(Date.now() / 1000);

const toUser = (row: TUserRow): TUser => ({
  id: row.id,
  email: row.email,
  displayName: row.display_name,
  isInstanceAdmin: row.is_instance_admin === 1,
  hasPassword: row.password_hash !== null,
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

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    migrate(ctx.storage, AUTH_MIGRATIONS);
    this.mailer = createMailer(env.MAIL_MODE, (mail) => this.capture(mail));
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

  private insertUser(email: string, displayName: string, passwordHash: string | null): TUserRow {
    const isFirstUser = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM users").one().n === 0;
    const row: TUserRow = {
      id: crypto.randomUUID(),
      email,
      display_name: displayName,
      password_hash: passwordHash,
      // The first account on a fresh instance administers it (same as Plane's instance setup).
      is_instance_admin: isFirstUser ? 1 : 0,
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
  }): Promise<TResult<{ user: TUser; session: TSession }>> {
    if (!input.allowSignup) return fail(403, "signup_disabled");
    if (!isAcceptablePassword(input.password)) return fail(400, "weak_password");
    if (this.userByEmail(input.email)) return fail(409, "email_taken");
    const hash = await hashPassword(input.password, this.iterations);
    // Re-check after the await: another request may have created the account meanwhile.
    if (this.userByEmail(input.email)) return fail(409, "email_taken");
    const displayName = input.displayName?.trim().slice(0, 64) || displayNameFromEmail(input.email);
    const row = this.insertUser(input.email, displayName, hash);
    return ok({ user: toUser(row), session: this.createSession(row.id, "password") });
  }

  async login(input: { email: string; password: string }): Promise<TResult<{ user: TUser; session: TSession }>> {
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
  async requestMagicLink(input: { email: string; appOrigin: string; allowSignup: boolean }): Promise<TResult<null>> {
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
    if (!exists && !input.allowSignup) return ok(null);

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
        if (!input.allowSignup) return fail(403, "signup_disabled");
        row = this.insertUser(link.email, displayNameFromEmail(link.email), null);
        created = true;
      }
      // Proving control of the inbox clears a password lock-out.
      this.sql.exec("DELETE FROM login_failures WHERE email = ?", link.email);
      return ok({ user: toUser(row), session: this.createSession(row.id, "magic_link"), created });
    });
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
        `SELECT w.id, w.slug, w.name, m.role FROM workspace_members m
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
