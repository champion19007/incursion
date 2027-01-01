// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The browser sync client. It keeps a local copy of the workspace, applies the user's edits at once
// (optimistically), sends them to the workspace Durable Object, and reconciles with what the server
// commits. In the browser it runs inside a Web Worker that owns the SQLite (OPFS) database.
//
// Model: `s_*` tables hold server-confirmed rows; the plain tables (what the UI reads) are the
// confirmed rows with the pending edits applied on top. When the server's state changes while edits
// are pending, the view is rebuilt from the confirmed rows plus the pending edits. Simple and always
// consistent; see docs/architecture.md for when to optimise it.

import { applyCommitted, TABLE, TABLES_CHILDREN_FIRST, type TSqlLike } from "./apply";
import { CLIENT_SCHEMA_VERSION, ensureClientSchema } from "./client-schema";
import {
  ENTITIES,
  MAX_OPS_PER_BATCH,
  type TCommittedOp,
  type TEntity,
  type TOperation,
  type TOpType,
  type TRow,
  type TSnapshot,
} from "./types";

export type TSocketLike = {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open" | "message" | "close" | "error", listener: (event: { data?: unknown }) => void): void;
};

export type TSyncStatus = "offline" | "connecting" | "catching_up" | "live";

/** One change to make: fields are in API form (arrays for id lists, booleans for flags). */
export type TEdit = { entity: TEntity; type: TOpType; entityId: string; fields?: Record<string, unknown> };

export type TRejection = { op: TOperation; status: number; code: string; field?: string };

export type TSyncClientOptions = {
  sql: TSqlLike;
  userId: string;
  /** Stable per browser tab/device; 8-64 characters of [A-Za-z0-9_-]. */
  clientId: string;
  openSocket: () => TSocketLike;
  fetchSnapshot: () => Promise<TSnapshot>;
  /** Called after local data changed, with the entities that changed. */
  onChange?: (entities: Set<TEntity>) => void;
  /** Called when the server refused one of this client's edits (it has been rolled back). */
  onReject?: (rejection: TRejection) => void;
  onStatus?: (status: TSyncStatus) => void;
  /**
   * The server runs a newer version of this code: syncing has stopped, and the page should
   * reload to get it. The new code then replaces the local copy (CLIENT_SCHEMA_VERSION).
   */
  onOutdated?: () => void;
  /** A write failed. Returns the same data on storage that works, or nothing when that would not help. */
  onWriteFailed?: (error: unknown) => TSqlLike | undefined;
  newId?: () => string;
  now?: () => number;
  /** Reconnect backoff bounds in ms. */
  backoff?: { minMs: number; maxMs: number };
  heartbeatMs?: number;
  /** How long the server may stay silent after an edit or a ping before the connection counts as lost. */
  answerMs?: number;
};

type TServerMessage = { type: string } & Record<string, unknown>;

/** Messages that carry committed edits. Several in a row are applied together. */
const carriesEdits = (message: TServerMessage) => message.type === "ops" || message.type === "ack";

const ALL_ENTITIES = new Set<TEntity>(ENTITIES);

/** API-form fields (arrays, booleans) to the storage form used in SQLite. */
const toStorage = (fields: Record<string, unknown>): TRow => {
  const out: TRow = {};
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) out[key] = JSON.stringify([...new Set(value)]);
    else if (value && typeof value === "object") out[key] = JSON.stringify(value);
    else if (typeof value === "boolean") out[key] = value ? 1 : 0;
    else out[key] = value;
  }
  return out;
};

/** Deletes cascade, and a new default state clears the old one; any other edit writes only its own row. */
const changesOneRow = (op: Pick<TOperation, "type" | "entity" | "fields">) =>
  op.type !== "delete" && !(op.entity === "state" && op.fields.is_default);

export class SyncClient {
  private sql: TSqlLike;
  private readonly options: TSyncClientOptions;
  private readonly newId: () => string;
  private readonly now: () => number;
  private socket: TSocketLike | null = null;
  private status: TSyncStatus = "offline";
  private stopped = true;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private answerTimer: ReturnType<typeof setTimeout> | null = null;
  /** Messages received and not yet applied. */
  private readonly inbox: TServerMessage[] = [];
  /** Serialises message handling, including async snapshot loads. */
  private queue: Promise<void> = Promise.resolve();
  /** Column names per table, read once. */
  private readonly columns = new Map<string, Set<string>>();

  constructor(options: TSyncClientOptions) {
    this.options = options;
    this.sql = options.sql;
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => Date.now());
    // One transaction, so one save to disk. Saved one by one, the 140 or so tables and indexes kept a
    // new workspace's first screen waiting for seconds.
    this.transaction(() => ensureClientSchema(this.sql));
  }

  // Public API

  get lastSeq(): number {
    return Number(this.sql.exec("SELECT value FROM sync_meta WHERE key = 'last_seq'").toArray()[0]?.value ?? 0);
  }

  get pending(): TOperation[] {
    return this.sql
      .exec("SELECT op FROM pending_ops ORDER BY n")
      .toArray()
      .map((row) => JSON.parse(String(row.op)) as TOperation);
  }

  get connectionStatus(): TSyncStatus {
    return this.status;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.stopHeartbeat();
    this.answered();
    this.socket?.close(1000, "stopped");
    this.socket = null;
    this.setStatus("offline");
  }

  /** Makes one edit. See mutateAll. */
  mutate(entity: TEntity, type: TOpType, entityId: string, fields: Record<string, unknown> = {}): TOperation {
    return this.mutateAll([{ entity, type, entityId, fields }])[0]!;
  }

  /**
   * Makes edits: visible locally at once, queued until the server confirms them, sent now if online.
   * They are saved to disk once, together: a save takes about 100 ms, however little it holds.
   */
  mutateAll(edits: TEdit[]): TOperation[] {
    const ops = edits.map(({ entity, type, entityId, fields = {} }): TOperation => ({
      id: this.newId(),
      clientId: this.options.clientId,
      type,
      entity,
      entityId,
      fields,
      ts: this.now(),
      baseSeq: this.lastSeq,
    }));
    this.transaction(() => {
      for (const op of ops) {
        this.sql.exec("INSERT INTO pending_ops (op_id, op) VALUES (?, ?)", op.id, JSON.stringify(op));
        this.applyLocal(op);
      }
    });
    this.changed(new Set(ops.map((op) => op.entity)));
    if (this.status === "live") this.sendOps(ops);
    return ops;
  }

  /** Resolves once every server message received so far has been applied. */
  whenIdle(): Promise<void> {
    return this.queue;
  }

  /** Reads from the view tables (what the UI shows). */
  query(sql: string, ...bindings: unknown[]): TRow[] {
    return this.sql.exec(sql, ...bindings).toArray();
  }

  // Connection

  private connect() {
    this.setStatus("connecting");
    const socket = this.options.openSocket();
    this.socket = socket;
    socket.addEventListener("open", () => {
      socket.send(
        JSON.stringify({
          type: "hello",
          clientId: this.options.clientId,
          lastSeq: this.lastSeq,
          schema: CLIENT_SCHEMA_VERSION,
        })
      );
      this.startHeartbeat(socket);
    });
    socket.addEventListener("message", (event) => {
      this.answered();
      let message: TServerMessage;
      try {
        message = JSON.parse(String(event.data)) as TServerMessage;
      } catch {
        return;
      }
      this.inbox.push(message);
      this.queue = this.queue
        .then(() => this.handleNext())
        .catch((error: unknown) => console.error("sync: message failed", error));
    });
    socket.addEventListener("close", () => this.disconnected(socket));
    socket.addEventListener("error", () => {
      // A close event follows; reconnection is handled there.
    });
  }

  private disconnected(socket: TSocketLike) {
    if (this.socket !== socket) return;
    this.socket = null;
    this.stopHeartbeat();
    this.answered();
    this.setStatus("offline");
    if (!this.stopped) this.scheduleReconnect();
  }

  /**
   * A connection can die without a close event (a network change, a sleeping laptop). Something was
   * sent, so an answer is due; without one, connect again, which sends the unconfirmed edits again.
   */
  private expectAnswer(socket: TSocketLike) {
    this.answerTimer ??= setTimeout(() => {
      this.disconnected(socket);
      socket.close();
    }, this.options.answerMs ?? 15_000);
  }

  private answered() {
    if (this.answerTimer) clearTimeout(this.answerTimer);
    this.answerTimer = null;
  }

  private scheduleReconnect() {
    const { minMs, maxMs } = this.options.backoff ?? { minMs: 1000, maxMs: 30_000 };
    const delay = Math.min(maxMs, minMs * 2 ** this.attempt);
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.stopped) this.connect();
    }, delay);
  }

  private startHeartbeat(socket: TSocketLike) {
    this.stopHeartbeat();
    // Answered by the runtime without waking the Durable Object; keeps proxies from idling us out.
    this.heartbeat = setInterval(() => {
      socket.send('{"type":"ping"}');
      this.expectAnswer(socket);
    }, this.options.heartbeatMs ?? 30_000);
  }

  private stopHeartbeat() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private setStatus(status: TSyncStatus) {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatus?.(status);
  }

  // Server messages

  private async handleNext() {
    const next = this.inbox[0];
    // Already applied, together with an earlier message.
    if (!next) return;
    if (!carriesEdits(next)) return this.handle(this.inbox.shift()!);
    // The answers to edits sent together arrive together: let the rest come in, and save them once.
    if (this.pending.length > 1) await new Promise((resolve) => setTimeout(resolve));
    const other = this.inbox.findIndex((message) => !carriesEdits(message));
    const together = this.inbox.splice(0, other === -1 ? this.inbox.length : other);
    try {
      this.applyServerOps(together);
    } catch (error) {
      if (together.length === 1) throw error;
      // One of them does not fit this copy; the others still must.
      for (const message of together) {
        try {
          this.applyServerOps([message]);
        } catch (failure) {
          console.error("sync: message failed", failure);
        }
      }
    }
  }

  private async handle(message: TServerMessage) {
    switch (message.type) {
      case "welcome": {
        if (message.catchUp === "snapshot") await this.loadSnapshotOrReconnect();
        else if (message.catchUp === "ops") {
          this.setStatus("catching_up");
          return;
        }
        this.goLive();
        return;
      }
      case "reload":
        this.stop();
        this.options.onOutdated?.();
        return;
      case "caught_up":
        this.setLastSeq(Math.max(this.lastSeq, Number(message.seq)));
        this.goLive();
        return;
      case "reject": {
        const removed = this.transaction(() => {
          const ops = this.removePendingAndDependents(String(message.opId));
          this.rebuildView();
          return ops;
        });
        const primary = removed[0];
        if (primary) {
          const rejection: TRejection = { op: primary, status: Number(message.status), code: String(message.code) };
          if (typeof message.field === "string") rejection.field = message.field;
          this.options.onReject?.(rejection);
        }
        for (let i = 1; i < removed.length; i++) {
          const dep = removed[i]!;
          this.options.onReject?.({ op: dep, status: 404, code: "dependency_rejected" });
        }
        const entities = new Set<TEntity>(removed.map((op) => op.entity));
        this.changed(entities.size > 0 ? entities : ALL_ENTITIES);
        return;
      }
      case "resync":
        await this.loadSnapshotOrReconnect();
        this.goLive();
        return;
      default:
        return;
    }
  }

  private goLive() {
    this.attempt = 0;
    this.setStatus("live");
    // Everything not yet confirmed is (re)sent. The server ignores operations it already applied.
    this.sendOps(this.pending);
  }

  private sendOps(ops: TOperation[]) {
    if (ops.length === 0 || !this.socket) return;
    for (let i = 0; i < ops.length; i += MAX_OPS_PER_BATCH)
      this.socket.send(JSON.stringify({ type: "ops", ops: ops.slice(i, i + MAX_OPS_PER_BATCH) }));
    this.expectAnswer(this.socket);
  }

  /** The server offers a snapshot once per connection, so after a failure only a new one gets it. */
  private async loadSnapshotOrReconnect() {
    const socket = this.socket;
    try {
      await this.loadSnapshot();
    } catch (error) {
      socket?.close();
      throw error;
    }
  }

  private async loadSnapshot() {
    this.setStatus("catching_up");
    const snapshot = await this.options.fetchSnapshot();
    this.transaction(() => {
      for (const table of TABLES_CHILDREN_FIRST) this.sql.exec(`DELETE FROM s_${table}`);
      for (const entity of ENTITIES) {
        for (const raw of snapshot.entities[entity] ?? []) {
          const row = this.knownFields(entity, raw);
          const columns = Object.keys(row);
          this.sql.exec(
            `INSERT INTO s_${TABLE[entity]} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
            ...Object.values(row)
          );
        }
      }
      this.setLastSeq(snapshot.seq);
      this.rebuildView();
    });
    this.changed(ALL_ENTITIES);
  }

  // Local state

  /**
   * The fields this version of the client stores. A newer server may send entities or fields
   * this copy has no table or column for; they are skipped (the copy reloads when the app
   * updates, because its schema version changes).
   */
  private knownFields(entity: TEntity, fields: TRow): TRow {
    const columns = this.columnsOf(entity);
    return Object.fromEntries(Object.entries(fields).filter(([key]) => columns.has(key)));
  }

  private columnsOf(entity: TEntity): Set<string> {
    const table = TABLE[entity];
    let columns = this.columns.get(table);
    if (!columns) {
      columns = new Set(
        this.sql
          .exec(`PRAGMA table_info(s_${table})`)
          .toArray()
          .map((row) => String(row.name))
      );
      this.columns.set(table, columns);
    }
    return columns;
  }

  /** Applies "ops" and "ack" messages, in order, in one save. An ack also confirms one of our own edits. */
  private applyServerOps(messages: TServerMessage[]) {
    const acks = messages.filter((message) => message.type === "ack");
    const isAck = acks.length > 0;
    const known = new Set<string>(ENTITIES);
    const lastSeq = this.lastSeq;
    const fresh = messages.flatMap((message) => message.ops as TCommittedOp[]).filter((op) => op.seq > lastSeq);
    // The ops were parsed from this message; trimming their fields in place is safe.
    for (const op of fresh) if (known.has(op.entity)) op.fields = this.knownFields(op.entity, op.fields);
    if (fresh.length === 0 && !isAck) return;
    const stored = fresh.filter((op) => known.has(op.entity));
    this.transaction(() => {
      // Edits the view shows that the confirmed copy did not have when they were made.
      const confirmed = acks.flatMap((ack) => this.removePending(String(ack.opId)) ?? []);
      const shown = [...confirmed, ...this.pending];
      const oneRowEach = [...stored, ...shown].every(changesOneRow);
      if (oneRowEach) for (const op of shown) this.dropUnconfirmedRow(op);
      for (const op of stored) applyCommitted(this.sql, op, "s_");
      if (fresh.length > 0) this.setLastSeq(Math.max(...fresh.map((op) => op.seq)));
      try {
        if (oneRowEach) this.refreshRows([...stored, ...shown]);
        else if (isAck || shown.length > 0) this.rebuildView();
        else for (const op of stored) applyCommitted(this.sql, op, "");
      } catch {
        this.rebuildView();
      }
    });
    const changed = new Set<TEntity>(stored.map((op) => op.entity));
    if (isAck && changed.size === 0) for (const entity of ENTITIES) changed.add(entity);
    if (changed.size > 0) this.changed(changed);
  }

  /** Takes a row only a pending edit made out of the view, so the server's rows keep their order. */
  private dropUnconfirmedRow({ entity, entityId }: TOperation) {
    const table = TABLE[entity];
    this.sql.exec(
      `DELETE FROM ${table} WHERE id = ? AND NOT EXISTS (SELECT 1 FROM s_${table} WHERE id = ?)`,
      entityId,
      entityId
    );
  }

  /**
   * rebuildView() for edits that change one row each: only those rows can differ from the confirmed
   * copy, so only they are copied again. A rebuild rewrites every row the workspace has.
   */
  private refreshRows(ops: Pick<TOperation, "entity" | "entityId">[]) {
    for (const { entity, entityId } of ops) {
      const table = TABLE[entity];
      const values = [...this.columnsOf(entity)].filter((column) => column !== "id");
      this.sql.exec(
        `INSERT INTO ${table} SELECT * FROM s_${table} WHERE id = ?
         ON CONFLICT(id) DO UPDATE SET ${values.map((column) => `${column} = excluded.${column}`).join(", ")}`,
        entityId
      );
    }
    for (const op of this.pending) this.applyLocal(op);
  }

  /** The view = confirmed rows, then every pending edit in order. */
  private rebuildView() {
    for (const table of TABLES_CHILDREN_FIRST) this.sql.exec(`DELETE FROM ${table}`);
    for (const table of TABLES_CHILDREN_FIRST) this.sql.exec(`INSERT INTO ${table} SELECT * FROM s_${table}`);
    for (const op of this.pending) this.applyLocal(op);
  }

  /** Applies a pending edit to the view, filling the values the server would assign. */
  private applyLocal(op: TOperation) {
    const given = toStorage(op.fields);
    const nowSeconds = Math.floor(this.now() / 1000);
    const fields =
      op.type === "create"
        ? { ...this.localDefaults(op.entity, given, nowSeconds, op.entityId), ...given }
        : op.type === "update"
          ? { ...given, updated_at: nowSeconds }
          : given;
    try {
      applyCommitted(this.sql, { type: op.type, entity: op.entity, entityId: op.entityId, fields }, "");
    } catch {
      // The edit no longer fits local data (for example its parent was deleted). The server will
      // decide; a rejection then rolls it back.
    }
  }

  private localDefaults(entity: TEntity, fields: TRow, nowSeconds: number, entityId: string): TRow {
    const stamp = { created_by: this.options.userId, created_at: nowSeconds, updated_at: nowSeconds };
    const nextSort = (table: string) =>
      Number(
        this.sql
          .exec(`SELECT coalesce(max(sort_order), 0) AS m FROM ${table} WHERE project_id = ?`, fields.project_id)
          .toArray()[0]?.m
      ) + 65_535;
    switch (entity) {
      case "project":
        return { description: "", network: 2, guest_view_all_features: 0, ...stamp };
      case "state":
        return { sort_order: nextSort("states"), is_default: 0, ...stamp };
      case "label":
        return { sort_order: nextSort("labels"), ...stamp };
      case "section":
        return { sort_order: nextSort("sections"), ...stamp };
      case "work_item": {
        const sequence = Number(
          this.sql
            .exec("SELECT coalesce(max(sequence_id), 0) AS m FROM work_items WHERE project_id = ?", fields.project_id)
            .toArray()[0]?.m
        );
        const defaultState = this.sql
          .exec("SELECT id FROM states WHERE project_id = ? AND is_default = 1", fields.project_id)
          .toArray()[0]?.id;
        return {
          // Provisional: the server assigns the real number and the ack replaces it.
          sequence_id: sequence + 1,
          state_id: defaultState ?? "",
          priority: "none",
          description_html: "",
          sort_order: nextSort("work_items"),
          ...stamp,
        };
      }
      case "intake_item": {
        // A new request is pending triage, in its work item's project (the server decides the same).
        const item = this.sql.exec("SELECT project_id FROM work_items WHERE id = ?", fields.work_item_id).toArray()[0];
        return { project_id: item?.project_id ?? "", status: -2, source: "IN_APP", ...stamp };
      }
      case "cycle":
        return { description: "", sort_order: nextSort("cycles"), ...stamp };
      case "view":
        return {
          description: "",
          access: 1,
          rich_filters: "{}",
          display_filters: "{}",
          display_properties: "{}",
          sort_order: nextSort("views"),
          ...stamp,
        };
      case "module":
        return { description: "", status: "backlog", member_ids: "[]", sort_order: nextSort("modules"), ...stamp };
      // Each is in its work item's project, as the server decides.
      case "comment":
      case "work_item_link":
      case "work_item_relation": {
        const projectId = this.sql
          .exec("SELECT project_id FROM work_items WHERE id = ?", fields.work_item_id)
          .toArray()[0]?.project_id;
        return { project_id: projectId ?? "", ...stamp };
      }
      case "goal":
        return { description: "", status: "planned", target_date: null, work_item_ids: "[]", ...stamp };
      case "idea":
        return { description: "", status: "inbox", goal_id: null, work_item_id: null, ...stamp };
      case "agile_item": {
        const item = this.sql.exec("SELECT project_id, parent_id FROM work_items WHERE id = ?", entityId).toArray()[0];
        return {
          project_id: item?.project_id ?? "",
          kind: item?.parent_id ? "task" : "story",
          issue_type: "",
          severity: "normal",
          priority: "",
          blocked_note: "",
          client_requirement: 0,
          team_requirement: 0,
          is_iocaine: 0,
          lane: "",
          role_points: "{}",
          attributes: "{}",
          epic_ids: "[]",
          version: 0,
          ...stamp,
        };
      }
      case "work_item_subscription":
      case "reaction":
      case "vote": {
        const projectId = this.sql
          .exec("SELECT project_id FROM work_items WHERE id = ?", fields.work_item_id)
          .toArray()[0]?.project_id;
        return { project_id: projectId ?? "", user_id: this.options.userId, ...stamp };
      }
      case "agile_config":
        return {
          lanes: "[]",
          estimation_roles: "[]",
          custom_fields: "[]",
          wip_limits: "{}",
          severities: "[]",
          priorities: "[]",
          issue_types: "[]",
          workflows: "{}",
          roles: "[]",
          ...stamp,
        };
      case "budget":
        return { planned_amount: "0.00", ...stamp };
      case "expense":
        return { category: "", ...stamp };
      case "board":
        return { description: "", fields: "[]", template: "custom", is_archived: 0, ...stamp };
      case "board_card": {
        const projectId = this.sql
          .exec("SELECT project_id FROM boards WHERE id = ?", fields.board_id)
          .toArray()[0]?.project_id;
        return {
          project_id: projectId ?? "",
          description: "",
          properties: "{}",
          work_item_id: null,
          is_archived: 0,
          ...stamp,
        };
      }
      case "checklist_item": {
        // Last in its work item's list, unticked, as the server decides.
        const projectId = this.sql
          .exec("SELECT project_id FROM work_items WHERE id = ?", fields.work_item_id)
          .toArray()[0]?.project_id;
        const last = this.sql
          .exec(
            "SELECT coalesce(max(sort_order), 0) AS m FROM checklist_items WHERE work_item_id = ?",
            fields.work_item_id
          )
          .toArray()[0]?.m;
        return { project_id: projectId ?? "", done: 0, sort_order: Number(last) + 65_535, ...stamp };
      }
      case "goal_metric": {
        const projectId = this.sql
          .exec("SELECT project_id FROM goals WHERE id = ?", fields.goal_id)
          .toArray()[0]?.project_id;
        return { project_id: projectId ?? "", unit: "", start_value: "0.0000", current_value: "0.0000", ...stamp };
      }
      // A favourite is always its maker's (the server sets user_id the same way).
      case "favorite":
        return { user_id: this.options.userId, ...stamp };
      default:
        return stamp;
    }
  }

  private removePending(opId: string): TOperation | null {
    const row = this.sql.exec("SELECT op FROM pending_ops WHERE op_id = ?", opId).toArray()[0];
    if (!row) return null;
    this.sql.exec("DELETE FROM pending_ops WHERE op_id = ?", opId);
    return JSON.parse(String(row.op)) as TOperation;
  }

  private removePendingAndDependents(opId: string): TOperation[] {
    const primary = this.removePending(opId);
    if (!primary) return [];
    const removed: TOperation[] = [primary];
    const deadEntityIds = new Set<string>([primary.entityId]);

    const remaining = this.sql.exec("SELECT op_id, op FROM pending_ops ORDER BY n").toArray();
    for (const row of remaining) {
      const op = JSON.parse(String(row.op)) as TOperation;
      const referencesDead =
        deadEntityIds.has(String(op.entityId)) ||
        deadEntityIds.has(String(op.fields.work_item_id ?? "")) ||
        deadEntityIds.has(String(op.fields.parent_id ?? "")) ||
        deadEntityIds.has(String(op.fields.related_id ?? ""));
      if (referencesDead) {
        this.sql.exec("DELETE FROM pending_ops WHERE op_id = ?", row.op_id);
        deadEntityIds.add(String(op.entityId));
        removed.push(op);
      }
    }
    return removed;
  }

  private setLastSeq(seq: number) {
    this.sql.exec(
      "INSERT INTO sync_meta (key, value) VALUES ('last_seq', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      String(seq)
    );
  }

  private changed(entities: Set<TEntity>) {
    this.options.onChange?.(entities);
  }

  private transaction<T>(fn: () => T): T {
    try {
      return this.attemptTransaction(fn);
    } catch (error) {
      const other = this.options.onWriteFailed?.(error);
      if (!other) throw error;
      this.sql = other;
      return this.attemptTransaction(fn);
    }
  }

  private attemptTransaction<T>(fn: () => T): T {
    this.sql.exec("BEGIN");
    try {
      const result = fn();
      this.sql.exec("COMMIT");
      return result;
    } catch (error) {
      // SQLite may have rolled back already; its first error is the one that says what went wrong.
      try {
        this.sql.exec("ROLLBACK");
      } catch {
        // Nothing left to roll back.
      }
      throw error;
    }
  }
}
