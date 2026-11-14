// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { DurableObject } from "cloudflare:workers";
import { authStub } from "../auth/stub";
import type { TWorkspaceRef } from "../auth/auth-do";
import type { Env } from "../env";
import { sendAlert, defaultDeps } from "../ops/alerts";
import {
  exportDatabase,
  loadBackup,
  readMeta,
  restoreDatabase,
  storeBackup,
  utcDay,
  workspaceBackupKey,
  writeMeta,
} from "../ops/backup";
import { fail, migrate, ok, type TResult } from "../sql";
import {
  canAddMember,
  canChangeRole,
  canLeave,
  canRemoveMember,
  canSeeMemberEmails,
  canUploadFile,
  canViewWorkspace,
  isRole,
  ROLE,
  type TDenied,
  type TRole,
} from "./permissions";
import { parseClientMessage, PING, PONG, PROTOCOL_VERSION, type TPresence, type TServerMessage } from "./protocol";
import { WORKSPACE_MIGRATIONS } from "./schema";
import { SyncEngine, type TCommitted } from "./sync/engine";
import { snapshotFor, type TRow } from "./sync/model";
import { snapshotWrites } from "./sync/snapshots";
import { digestsFor, DIGEST_DELAY_MS } from "./email-digest";
import { applyDelivery, hookAnswer, hookRowId, normalize, type THookRequest, type TProvider } from "./hooks";
import { CATCH_UP_CHUNK, type TCommittedOp, type TEntity, type TOperation } from "./sync/types";

/** Header the routing Worker sets after authenticating the user. Clients cannot reach the DO directly. */
export const USER_HEADER = "x-qq-user-id";
export const MAX_SOCKETS_PER_USER = 20;
const INDEX_RETRY_MS = 30_000;
const DAILY_MS = 24 * 60 * 60 * 1000;
/** Keep each outgoing ops message well under the 1 MiB WebSocket frame limit. */
const MAX_OPS_MESSAGE_CHARS = 512 * 1024;

export type TSnapshot = { schemaVersion: number; seq: number; entities: Record<TEntity, TRow[]> };

export type TMemberUser = { id: string; email: string; displayName: string };
export type TMemberView = { userId: string; displayName: string; email?: string; role: TRole };

type TSocketAttachment = { userId: string; clientId: string | null };

export type TBackupWritten = { key: string; bytes: number; counts: Record<string, number> };
export type TRestored = { expected: Record<string, number>; actual: Record<string, number>; schemaVersion: number };

const LAST_BACKUP_DAY = "last_backup_day";
const LAST_SNAPSHOT_DAY = "last_snapshot_day";
/** Operation numbers that a restore rolled back: [after, upTo] pairs, as JSON. */
const RESTORED_RANGES = "restored_seq_ranges";
/** When the next email digest goes out (ms), or "" when none is waiting. */
const DIGEST_DUE = "digest_due_at";
/** Notifications created up to this time (s) have been emailed. */
const DIGEST_SENT_THROUGH = "digest_sent_through";
/** When daily housekeeping next runs (ms). */
const NEXT_DAILY = "next_daily_at";

const now = () => Math.floor(Date.now() / 1000);
const denied = (d: TDenied) => fail(d.status, d.code);

export class WorkspaceDO extends DurableObject<Env> {
  private readonly sql: SqlStorage;
  private readonly schemaVersion: number;
  private readonly sync: SyncEngine;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.schemaVersion = migrate(ctx.storage, WORKSPACE_MIGRATIONS);
    this.sync = new SyncEngine(ctx.storage);
    // Heartbeats are answered by the runtime and do not wake (or bill) the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    // Daily housekeeping (operation-log compaction, member-index refresh).
    void ctx.blockConcurrencyWhile(async () => {
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + DAILY_MS);
    });
  }

  // ---------------------------------------------------------------- reads

  private workspace(): TWorkspaceRef | undefined {
    return this.sql.exec<TWorkspaceRef>("SELECT id, slug, name FROM workspace WHERE singleton = 1").toArray()[0];
  }

  private roleOf(userId: string): TRole | null {
    const row = this.sql.exec<{ role: number }>("SELECT role FROM members WHERE user_id = ?", userId).toArray()[0];
    return row && isRole(row.role) ? row.role : null;
  }

  private adminCount() {
    return this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM members WHERE role = ?", ROLE.ADMIN).one().n;
  }

  private memberView(userId: string, withEmail: boolean): TMemberView | undefined {
    const row = this.sql
      .exec<{ user_id: string; email: string; display_name: string; role: number }>(
        "SELECT user_id, email, display_name, role FROM members WHERE user_id = ?",
        userId
      )
      .toArray()[0];
    if (!row || !isRole(row.role)) return undefined;
    const view: TMemberView = { userId: row.user_id, displayName: row.display_name, role: row.role };
    if (withEmail) view.email = row.email;
    return view;
  }

  // ---------------------------------------------------------------- RPC

  /** Creates the workspace with its owner as admin. Idempotent for the same workspace id. */
  async init(input: { workspace: TWorkspaceRef; owner: TMemberUser }): Promise<TResult<null>> {
    const existing = this.workspace();
    if (existing) return existing.id === input.workspace.id ? ok(null) : fail(409, "already_initialised");
    const t = now();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        "INSERT INTO workspace (singleton, id, slug, name, owner_id, created_at) VALUES (1, ?, ?, ?, ?, ?)",
        input.workspace.id,
        input.workspace.slug,
        input.workspace.name,
        input.owner.id,
        t
      );
      this.sql.exec(
        "INSERT INTO members (user_id, email, display_name, role, joined_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        input.owner.id,
        input.owner.email,
        input.owner.displayName,
        ROLE.ADMIN,
        t,
        t
      );
    });
    await this.pushMemberIndex();
    return ok(null);
  }

  async roleFor(userId: string): Promise<TRole | null> {
    return this.roleOf(userId);
  }

  async info(actorId: string): Promise<TResult<{ workspace: TWorkspaceRef; role: TRole; schemaVersion: number }>> {
    const role = this.roleOf(actorId);
    const check = canViewWorkspace(role);
    const workspace = this.workspace();
    if (check || role === null) return denied(check ?? { status: 403, code: "not_a_member" });
    if (!workspace) return fail(404, "workspace_not_found");
    return ok({ workspace, role, schemaVersion: this.schemaVersion });
  }

  async listMembers(actorId: string): Promise<TResult<TMemberView[]>> {
    const role = this.roleOf(actorId);
    const check = canViewWorkspace(role);
    if (check || role === null) return denied(check ?? { status: 403, code: "not_a_member" });
    const withEmail = canSeeMemberEmails(role);
    const ids = this.sql.exec<{ user_id: string }>("SELECT user_id FROM members ORDER BY display_name").toArray();
    return ok(ids.map(({ user_id }) => this.memberView(user_id, withEmail)).filter((m) => m !== undefined));
  }

  async addMember(actorId: string, user: TMemberUser, role: unknown): Promise<TResult<TMemberView>> {
    const check = canAddMember(this.roleOf(actorId), role);
    if (check) return denied(check);
    if (!isRole(role)) return fail(400, "invalid_role");
    if (this.roleOf(user.id) !== null) return fail(409, "already_a_member");
    const t = now();
    this.sql.exec(
      "INSERT INTO members (user_id, email, display_name, role, joined_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      user.id,
      user.email,
      user.displayName,
      role,
      t,
      t
    );
    await this.pushMemberIndex();
    return ok(this.memberView(user.id, true)!);
  }

  async updateMemberRole(actorId: string, targetId: string, role: unknown): Promise<TResult<TMemberView>> {
    const check = canChangeRole(actorId, this.roleOf(actorId), targetId, this.roleOf(targetId), role);
    if (check) return denied(check);
    if (!isRole(role)) return fail(400, "invalid_role");
    this.sql.exec("UPDATE members SET role = ?, updated_at = ? WHERE user_id = ?", role, now(), targetId);
    this.sendToUser(targetId, { type: "role", role });
    await this.pushMemberIndex();
    return ok(this.memberView(targetId, true)!);
  }

  async removeMember(actorId: string, targetId: string): Promise<TResult<null>> {
    const check = canRemoveMember(actorId, this.roleOf(actorId), targetId, this.roleOf(targetId));
    if (check) return denied(check);
    this.removeFromProjects(actorId, targetId);
    this.sql.exec("DELETE FROM members WHERE user_id = ?", targetId);
    this.disconnectUser(targetId, "removed");
    await this.pushMemberIndex();
    return ok(null);
  }

  async leave(actorId: string): Promise<TResult<null>> {
    const check = canLeave(this.roleOf(actorId), this.adminCount());
    if (check) return denied(check);
    this.removeFromProjects(actorId, actorId);
    this.sql.exec("DELETE FROM members WHERE user_id = ?", actorId);
    this.disconnectUser(actorId, "left");
    await this.pushMemberIndex();
    return ok(null);
  }

  /** Every row the user may see and the seq it reflects, for a full (re)load. */
  async snapshot(actorId: string): Promise<TResult<TSnapshot>> {
    const check = canViewWorkspace(this.roleOf(actorId));
    if (check) return denied(check);
    // No await between these reads: the seq matches the rows exactly.
    return ok({
      schemaVersion: this.schemaVersion,
      seq: this.sync.currentSeq(),
      entities: snapshotFor(this.sql, actorId),
    });
  }

  /** Commits operations from a user (WebSocket path; also called directly by tests). */
  submit(actorId: string, op: TOperation, sender?: WebSocket) {
    const result = this.sync.commit(actorId, op);
    if (result.kind === "committed") {
      this.deliver(result.ops, sender);
      for (const userId of result.resync) this.sendToUser(userId, { type: "resync", seq: this.sync.currentSeq() });
    }
    return result;
  }

  private removeFromProjects(actorId: string, userId: string) {
    const memberships = this.sql
      .exec<{ id: string; project_id: string }>("SELECT id, project_id FROM project_members WHERE user_id = ?", userId)
      .toArray();
    const committed = memberships.map((m) =>
      this.sync.commitSystem(actorId, "project_member", "delete", m.id, {}, m.project_id)
    );
    this.deliver(committed);
  }

  async checkUpload(actorId: string): Promise<TResult<TWorkspaceRef>> {
    const check = canUploadFile(this.roleOf(actorId));
    const workspace = this.workspace();
    if (check) return denied(check);
    return workspace ? ok(workspace) : fail(404, "workspace_not_found");
  }

  // ---------------------------------------------------------------- membership index

  /** Pushes the full member list to the AuthDO index; retried by alarm on failure. */
  private async pushMemberIndex() {
    try {
      await this.syncIndexNow();
    } catch (error) {
      console.error("member index sync failed; retrying", error);
      await this.ctx.storage.setAlarm(Date.now() + INDEX_RETRY_MS);
    }
  }

  private async syncIndexNow() {
    const workspace = this.workspace();
    if (!workspace) return;
    const members = this.sql
      .exec<{ userId: string; role: number }>("SELECT user_id AS userId, role FROM members")
      .toArray();
    await authStub(this.env).replaceWorkspaceMembers(workspace.id, members);
  }

  /**
   * Email digests when one is due, and daily housekeeping. Throws if the index sync fails, so the
   * runtime retries with backoff.
   */
  override async alarm() {
    const workspace = this.workspace();
    // A restore-test copy that was not wiped (the test stopped half-way): remove it.
    if (workspace && !this.isWorkspaceObject(workspace.id)) {
      await this.wipe();
      return;
    }
    const nowMs = Date.now();
    const digestDue = Number(readMeta(this.sql, DIGEST_DUE) || 0);
    const dailyDue = Number(readMeta(this.sql, NEXT_DAILY) || 0) <= nowMs;
    if (dailyDue) {
      this.sync.compact();
      writeMeta(this.sql, NEXT_DAILY, String(nowMs + DAILY_MS));
    }
    await this.setNextAlarm();
    if (digestDue && digestDue <= nowMs) await this.sendDigests();
    if (dailyDue) {
      this.dailySnapshots();
      await this.dailyBackup();
    }
    await this.syncIndexNow();
  }

  /** The alarm wakes for whichever comes first: the next digest or the next daily housekeeping. */
  private async setNextAlarm() {
    const daily = Number(readMeta(this.sql, NEXT_DAILY) || Date.now() + DAILY_MS);
    const digest = Number(readMeta(this.sql, DIGEST_DUE) || Number.POSITIVE_INFINITY);
    await this.ctx.storage.setAlarm(Math.min(daily, digest));
  }

  // ---------------------------------------------------------------- email digests

  /** A digest goes out DIGEST_DELAY_MS after the first notification not yet emailed. */
  private async scheduleDigest() {
    if (readMeta(this.sql, DIGEST_DUE)) return;
    // The first digest ever covers notifications from now on, not the workspace's history.
    if (readMeta(this.sql, DIGEST_SENT_THROUGH) === undefined) {
      writeMeta(this.sql, DIGEST_SENT_THROUGH, String(now() - 1));
    }
    const due = Date.now() + DIGEST_DELAY_MS;
    writeMeta(this.sql, DIGEST_DUE, String(due));
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > due) await this.ctx.storage.setAlarm(due);
  }

  /** Emails unread notifications created since the last digest. At most once: a failed send is not retried. */
  async sendDigests() {
    const workspace = this.workspace();
    // A notification made later in this second has a later created_at than upTo, so the next digest has it.
    const upTo = now() - 1;
    const after = Number(readMeta(this.sql, DIGEST_SENT_THROUGH) ?? upTo);
    const digests = digestsFor(this.sql, after, upTo);
    writeMeta(this.sql, DIGEST_SENT_THROUGH, String(upTo));
    writeMeta(this.sql, DIGEST_DUE, "");
    if (!workspace || digests.length === 0) return 0;
    try {
      return await authStub(this.env).sendNotificationDigests({
        workspaceName: workspace.name,
        link: `${new URL(this.env.APP_ORIGIN).origin}/${workspace.slug}/notifications/`,
        digests,
      });
    } catch (error) {
      console.error("notification digest failed", error);
      return 0;
    }
  }

  // ---------------------------------------------------------------- provider connections

  /** Who made a connection (the Worker reveals its signing secret to that person only). */
  hookOwner(integrationId: string): string | null {
    const row = this.sql.exec("SELECT created_by FROM agile_integrations WHERE id = ?", integrationId).toArray()[0];
    return row ? String(row.created_by) : null;
  }

  /** Applies a webhook the Worker has verified. The answer's body is JSON text. */
  async receiveHook(request: THookRequest): Promise<{ status: number; body: string }> {
    const { integrationId, body, ...rest } = request;
    const row = this.workspace()
      ? this.sql.exec("SELECT provider FROM agile_integrations WHERE id = ?", integrationId).toArray()[0]
      : undefined;
    if (!row) return hookAnswer({ status: 404, body: { error: "not_found" } });
    let payload: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(body);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      payload = parsed as Record<string, unknown>;
    } catch {
      return hookAnswer({ status: 400, body: { error: "invalid_payload" } });
    }
    // Hashing is asynchronous, so the ids are worked out first. Everything after this runs
    // without an await: applyDelivery reads the connection again and the delivery is one turn.
    const delivery = normalize(row.provider as TProvider, payload, request.event);
    const ids = {
      issue: await hookRowId(integrationId, "issue", delivery.issue?.key ?? ""),
      comment: await hookRowId(integrationId, "comment", delivery.comment?.key ?? ""),
      delivery: await hookRowId(integrationId, "delivery", request.eventKey),
    };
    return hookAnswer(
      applyDelivery(
        {
          sql: this.sql,
          nowSeconds: Math.floor(Date.now() / 1000),
          submit: (actorId, entity, type, entityId, fields) =>
            this.submit(actorId, {
              id: crypto.randomUUID(),
              clientId: "provider-webhook",
              type,
              entity,
              entityId,
              fields,
              ts: Date.now(),
            }).kind === "committed",
          record: (entityId, fields, projectId) =>
            this.deliver([this.sync.commitSystem("system", "agile_delivery", "create", entityId, fields, projectId)]),
        },
        { ...rest, integrationId, payload, ids }
      )
    );
  }

  // ---------------------------------------------------------------- agile report snapshots

  /** Records each project's agile totals for the burndown, once a day (Django: a daily task). */
  dailySnapshots(day = utcDay(new Date())) {
    if (!this.workspace() || readMeta(this.sql, LAST_SNAPSHOT_DAY) === day) return;
    const nowSeconds = Math.floor(Date.now() / 1000);
    for (const project of this.sql.exec<{ id: string }>("SELECT id FROM projects").toArray()) {
      const committed = snapshotWrites(this.sql, project.id, day, "system", nowSeconds).map((write) =>
        this.sync.commitSystem("system", "agile_snapshot", write.type, write.entityId, write.fields, project.id)
      );
      this.deliver(committed);
    }
    writeMeta(this.sql, LAST_SNAPSHOT_DAY, day);
  }

  // ---------------------------------------------------------------- backups (rule 4)

  /** False for a scratch copy holding another workspace's data (the restore test). */
  private isWorkspaceObject(workspaceId: string) {
    return this.ctx.id.equals(this.env.WORKSPACE.idFromName(workspaceId));
  }

  private async dailyBackup() {
    const workspace = this.workspace();
    const day = utcDay(new Date());
    if (!workspace || readMeta(this.sql, LAST_BACKUP_DAY) === day) return;
    try {
      const result = await this.writeBackup(day);
      if (!result.ok) throw new Error(result.code);
    } catch (error) {
      console.error("daily backup failed", workspace.id, error);
      await sendAlert(
        this.env,
        `export-failed-${workspace.id}`,
        "Nightly export failed",
        `The daily export of workspace ${workspace.slug} (${workspace.id}) failed: ${String(error)}. It is retried tomorrow.`,
        defaultDeps()
      ).catch((alertError) => console.error("alert failed", alertError));
    }
  }

  /** Exports every table to R2 as backups/workspaces/<id>/<day>.json.gz. */
  async writeBackup(day = utcDay(new Date())): Promise<TResult<TBackupWritten>> {
    const workspace = this.workspace();
    if (!workspace) return fail(404, "workspace_not_found");
    if (!this.isWorkspaceObject(workspace.id)) return fail(409, "not_the_workspace_object");
    const backup = exportDatabase(this.sql, { kind: "workspace", id: workspace.id, schemaVersion: this.schemaVersion });
    const written = await storeBackup(this.env.FILES, workspaceBackupKey(workspace.id, day), backup);
    writeMeta(this.sql, LAST_BACKUP_DAY, day);
    return ok(written);
  }

  /**
   * Restores an export. "replace" restores this workspace's own export in place and makes
   * every client reload; "scratch" loads any workspace's export into an empty object (the
   * restore test), which never exports and is wiped afterwards.
   */
  async restoreBackup(key: string, mode: "replace" | "scratch"): Promise<TResult<TRestored>> {
    const backup = await loadBackup(this.env.FILES, key);
    if (!backup) return fail(404, "backup_not_found");
    if (backup.kind !== "workspace") return fail(400, "not_a_workspace_backup");
    if (backup.schemaVersion > this.schemaVersion) return fail(409, "backup_newer_than_code");
    const current = this.workspace();
    if (mode === "replace" && (!current || current.id !== backup.id || !this.isWorkspaceObject(current.id))) {
      return fail(409, "backup_is_for_another_workspace");
    }
    if (mode === "scratch" && current && this.isWorkspaceObject(current.id)) return fail(409, "not_a_scratch_object");

    const highestEver = this.highestSeqEver();
    const actual = restoreDatabase(this.ctx.storage, backup);
    const restoredTo = this.sync.currentSeq();
    // Operations after restoredTo were rolled back. Numbering continues above highestEver, so a
    // client that saw any of them must reload rather than catch up.
    if (highestEver > restoredTo) {
      writeMeta(this.sql, RESTORED_RANGES, JSON.stringify([...this.restoredRanges(), [restoredTo, highestEver]]));
    }
    if (mode === "replace") {
      for (const socket of this.ctx.getWebSockets()) this.send(socket, { type: "resync", seq: restoredTo });
      await this.pushMemberIndex();
    }
    return ok({ expected: backup.counts, actual, schemaVersion: backup.schemaVersion });
  }

  /** Deletes a scratch copy completely. Refuses on a real workspace. */
  async wipe(): Promise<TResult<null>> {
    const workspace = this.workspace();
    if (workspace && this.isWorkspaceObject(workspace.id)) return fail(409, "refusing_to_wipe_a_workspace");
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    return ok(null);
  }

  /** The highest operation number ever assigned, including ones a restore rolled back. */
  private highestSeqEver(): number {
    const row = this.sql.exec<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'oplog'").toArray()[0];
    return Math.max(Number(row?.seq ?? 0), this.sync.currentSeq());
  }

  private restoredRanges(): [number, number][] {
    try {
      const parsed: unknown = JSON.parse(readMeta(this.sql, RESTORED_RANGES) ?? "[]");
      return Array.isArray(parsed) ? (parsed as [number, number][]) : [];
    } catch {
      return [];
    }
  }

  // ---------------------------------------------------------------- WebSockets (hibernation API)

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const userId = request.headers.get(USER_HEADER);
    // The Worker checked membership already; check again here, where the data lives.
    if (!userId || this.roleOf(userId) === null) return new Response("forbidden", { status: 403 });
    if (this.ctx.getWebSockets(userId).length >= MAX_SOCKETS_PER_USER) {
      return new Response("too many connections", { status: 429 });
    }
    const pair = new WebSocketPair();
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [userId]);
    server.serializeAttachment({ userId, clientId: null } satisfies TSocketAttachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const attachment = ws.deserializeAttachment() as TSocketAttachment;
    const role = this.roleOf(attachment.userId);
    if (role === null) {
      ws.close(4003, "not a member");
      return;
    }
    const message = parseClientMessage(raw);
    if (!message) {
      this.send(ws, { type: "error", code: "bad_message" });
      return;
    }
    switch (message.type) {
      case "ping":
        this.send(ws, { type: "pong" });
        return;
      case "ops": {
        if (attachment.clientId === null) {
          this.send(ws, { type: "error", code: "hello_required" });
          return;
        }
        for (const op of message.ops) {
          // The socket's own clientId wins: a client cannot speak for another device.
          const result = this.submit(attachment.userId, { ...op, clientId: attachment.clientId }, ws);
          if (result.kind === "committed") {
            this.send(ws, { type: "ack", opId: op.id, ops: result.ops.map((c) => c.op) });
          } else if (result.kind === "duplicate") {
            this.send(ws, { type: "ack", opId: op.id, ops: [], duplicateOfSeq: result.seq });
          } else {
            const reply: TServerMessage = { type: "reject", opId: op.id, status: result.status, code: result.code };
            if (result.field) reply.field = result.field;
            this.send(ws, reply);
          }
        }
        return;
      }
      case "hello": {
        const firstHello = attachment.clientId === null;
        ws.serializeAttachment({ ...attachment, clientId: message.clientId } satisfies TSocketAttachment);
        const seq = this.sync.currentSeq();
        const catchUp = this.catchUpMode(message.lastSeq, seq);
        this.send(ws, {
          type: "welcome",
          protocol: PROTOCOL_VERSION,
          schemaVersion: this.schemaVersion,
          seq,
          catchUp,
          userId: attachment.userId,
          role,
          presence: this.presence(),
        });
        if (catchUp === "ops") this.replay(ws, attachment.userId, message.lastSeq ?? 0, seq);
        if (firstHello) {
          this.broadcast(
            { type: "presence", event: "join", userId: attachment.userId, clientId: message.clientId },
            ws
          );
        }
        return;
      }
    }
  }

  override async webSocketClose(ws: WebSocket, code: number) {
    this.handleGone(ws);
    try {
      ws.close(code === 1005 ? 1000 : code, "closing");
    } catch {
      // already closed
    }
  }

  override async webSocketError(ws: WebSocket) {
    this.handleGone(ws);
  }

  private handleGone(ws: WebSocket) {
    const attachment = ws.deserializeAttachment() as TSocketAttachment | null;
    if (attachment?.clientId) {
      this.broadcast(
        { type: "presence", event: "leave", userId: attachment.userId, clientId: attachment.clientId },
        ws
      );
    }
  }

  private catchUpMode(lastSeq: number | undefined, seq: number): "none" | "ops" | "snapshot" {
    if (!lastSeq) return seq === 0 ? "none" : "snapshot";
    if (lastSeq === seq) return "none";
    // Ahead of the server (restored database) or behind the retained log: reload everything.
    if (lastSeq > seq || this.sync.oldestSeq() > lastSeq + 1) return "snapshot";
    // The client saw operations a restore rolled back.
    if (this.restoredRanges().some(([after, upTo]) => lastSeq > after && lastSeq <= upTo)) return "snapshot";
    return "ops";
  }

  private replay(ws: WebSocket, userId: string, fromSeq: number, toSeq: number) {
    let after = fromSeq;
    while (after < toSeq) {
      const ops = this.sync.opsSince(userId, after, CATCH_UP_CHUNK);
      this.sendOps(ws, ops);
      after = this.sync.lastSeqOfPage(after, CATCH_UP_CHUNK);
    }
    this.send(ws, { type: "caught_up", seq: toSeq });
  }

  /** Sends committed operations to every connected socket allowed to see them, except the sender. */
  private deliver(committed: TCommitted[], sender?: WebSocket) {
    if (committed.length === 0) return;
    if (committed.some((c) => c.op.entity === "notification")) void this.scheduleDigest();
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === sender) continue;
      const attachment = socket.deserializeAttachment() as TSocketAttachment | null;
      if (!attachment?.clientId) continue;
      const visible = committed.filter((c) => c.audience.has(attachment.userId)).map((c) => c.op);
      this.sendOps(socket, visible);
    }
  }

  private sendOps(ws: WebSocket, ops: TCommittedOp[]) {
    let batch: TCommittedOp[] = [];
    let size = 0;
    for (const op of ops) {
      const length = JSON.stringify(op).length;
      if (batch.length > 0 && size + length > MAX_OPS_MESSAGE_CHARS) {
        this.send(ws, { type: "ops", ops: batch });
        batch = [];
        size = 0;
      }
      batch.push(op);
      size += length;
    }
    if (batch.length > 0) this.send(ws, { type: "ops", ops: batch });
  }

  private presence(): TPresence[] {
    const seen: TPresence[] = [];
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as TSocketAttachment | null;
      if (attachment?.clientId) seen.push({ userId: attachment.userId, clientId: attachment.clientId });
    }
    return seen;
  }

  private send(ws: WebSocket, message: TServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // socket closing; the close handler cleans up
    }
  }

  private broadcast(message: TServerMessage, except?: WebSocket) {
    const text = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except) continue;
      const attachment = socket.deserializeAttachment() as TSocketAttachment | null;
      if (!attachment?.clientId) continue;
      try {
        socket.send(text);
      } catch {
        // ignore; close handler runs separately
      }
    }
  }

  private sendToUser(userId: string, message: TServerMessage) {
    for (const socket of this.ctx.getWebSockets(userId)) this.send(socket, message);
  }

  private disconnectUser(userId: string, reason: string) {
    for (const socket of this.ctx.getWebSockets(userId)) {
      // A server-side close does not run webSocketClose, so announce the departure here.
      this.handleGone(socket);
      try {
        socket.close(4003, reason);
      } catch {
        // already closed
      }
    }
  }
}
