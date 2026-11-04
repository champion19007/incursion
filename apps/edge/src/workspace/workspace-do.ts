// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { DurableObject } from "cloudflare:workers";
import { authStub } from "../auth/stub";
import type { TWorkspaceRef } from "../auth/auth-do";
import type { Env } from "../env";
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

/** Header the routing Worker sets after authenticating the user. Clients cannot reach the DO directly. */
export const USER_HEADER = "x-qq-user-id";
export const MAX_SOCKETS_PER_USER = 20;
const INDEX_RETRY_MS = 30_000;

export type TMemberUser = { id: string; email: string; displayName: string };
export type TMemberView = { userId: string; displayName: string; email?: string; role: TRole };

type TSocketAttachment = { userId: string; clientId: string | null };

const now = () => Math.floor(Date.now() / 1000);
const denied = (d: TDenied) => fail(d.status, d.code);

export class WorkspaceDO extends DurableObject<Env> {
  private readonly sql: SqlStorage;
  private readonly schemaVersion: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.schemaVersion = migrate(ctx.storage, WORKSPACE_MIGRATIONS);
    // Heartbeats are answered by the runtime and do not wake (or bill) the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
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
    this.sql.exec("DELETE FROM members WHERE user_id = ?", targetId);
    this.disconnectUser(targetId, "removed");
    await this.pushMemberIndex();
    return ok(null);
  }

  async leave(actorId: string): Promise<TResult<null>> {
    const check = canLeave(this.roleOf(actorId), this.adminCount());
    if (check) return denied(check);
    this.sql.exec("DELETE FROM members WHERE user_id = ?", actorId);
    this.disconnectUser(actorId, "left");
    await this.pushMemberIndex();
    return ok(null);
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

  /** Throws on failure so the runtime retries the alarm with backoff. */
  override async alarm() {
    await this.syncIndexNow();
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
      case "hello": {
        const firstHello = attachment.clientId === null;
        ws.serializeAttachment({ ...attachment, clientId: message.clientId } satisfies TSocketAttachment);
        this.send(ws, {
          type: "welcome",
          protocol: PROTOCOL_VERSION,
          schemaVersion: this.schemaVersion,
          seq: 0,
          userId: attachment.userId,
          role,
          presence: this.presence(),
        });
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
