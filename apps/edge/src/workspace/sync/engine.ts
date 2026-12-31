// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Commits operations inside a workspace Durable Object: validate, check permissions, apply, number
// (seq) and log, all in one transaction, then report who may see each committed operation.

import { AUTOMATION_ACTOR } from "@incursion/edge-sync";
import {
  applyCommitted,
  audienceOf,
  mayReplay,
  prepare,
  projectCreationRows,
  Rejection,
  rowOf,
  type TPrepared,
  type TSqlLike,
} from "./model";
import type { TCommittedOp, TEntity, TOperation, TOpType } from "./types";
import { activityRows, leavingRows } from "./activity";
import { notificationRows } from "./notifications";
import { runAutomations, runScheduledAutomations, type TAutomationContext, type TCommitAction } from "./automation";
import { InvalidField } from "./validate";

/** Logged operations are kept this long; clients further behind reload a snapshot. */
export const OPLOG_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const SERVER_CLIENT_ID = "server";

export type TCommitted = { op: TCommittedOp; audience: Set<string> };

export type TCommitResult =
  | { kind: "committed"; ops: TCommitted[]; resync: string[] }
  | { kind: "duplicate"; seq: number }
  | { kind: "rejected"; status: number; code: string; field?: string };

type TLogRow = {
  seq: number;
  op_id: string;
  client_id: string;
  actor_id: string;
  type: TOpType;
  entity: TEntity;
  entity_id: string;
  project_id: string | null;
  owner_id: string | null;
  fields: string;
  client_ts: number;
  server_ts: number;
};

const toCommitted = (row: TLogRow): TCommittedOp => ({
  id: row.op_id,
  clientId: row.client_id,
  type: row.type,
  entity: row.entity,
  entityId: row.entity_id,
  fields: JSON.parse(row.fields) as Record<string, unknown>,
  ts: row.client_ts,
  seq: row.seq,
  actorId: row.actor_id,
  serverTs: row.server_ts,
  projectId: row.project_id,
});

export class SyncEngine {
  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly sql: TSqlLike = storage.sql
  ) {}

  currentSeq(): number {
    return Number(this.sql.exec("SELECT coalesce(max(seq), 0) AS s FROM oplog").toArray()[0]?.s ?? 0);
  }

  /** Lowest seq still in the log (0 when empty). */
  oldestSeq(): number {
    return Number(this.sql.exec("SELECT coalesce(min(seq), 0) AS s FROM oplog").toArray()[0]?.s ?? 0);
  }

  commit(
    actorId: string,
    op: TOperation,
    /** Set when an automation rule makes this change: bounds how far rules may chain. */
    automation: TAutomationContext = { depth: 0, executedRules: new Set() },
    /** Who the history and the notifications name, when not the person whose rights the change uses. */
    shownActor = actorId
  ): TCommitResult {
    const duplicate = this.sql.exec("SELECT seq FROM oplog WHERE op_id = ?", op.id).toArray()[0];
    if (duplicate) return { kind: "duplicate", seq: Number(duplicate.seq) };

    const nowMs = Date.now();
    let prepared: TPrepared;
    try {
      prepared = prepare(this.sql, actorId, op, Math.floor(nowMs / 1000));
    } catch (error) {
      return this.rejection(error);
    }
    // Who could see it before the change (for updates and deletes), unioned with after.
    const before =
      op.type === "create"
        ? new Set<string>()
        : audienceOf(this.sql, op.entity, prepared.projectId, prepared.ownerId, op.entityId);

    const logged: TLogRow[] = [];
    const rowBefore = op.type === "create" ? undefined : rowOf(this.sql, op.entity, op.entityId);
    const leaving =
      op.entity === "project_member" && op.type === "delete"
        ? leavingRows(this.sql, actorId, rowBefore, Math.floor(nowMs / 1000))
        : [];
    try {
      this.storage.transactionSync(() => {
        logged.push(
          this.logAndApply(
            actorId,
            op.id,
            op.clientId,
            op.type,
            op.entity,
            op.entityId,
            prepared.fields,
            prepared.projectId,
            prepared.ownerId,
            op.ts,
            nowMs
          )
        );
        for (const followUp of prepared.followUps ?? []) {
          logged.push(
            this.logAndApply(
              actorId,
              crypto.randomUUID(),
              SERVER_CLIENT_ID,
              followUp.type ?? "update",
              followUp.entity,
              followUp.entityId,
              followUp.fields,
              "projectId" in followUp ? (followUp.projectId ?? null) : prepared.projectId,
              followUp.ownerId ?? null,
              op.ts,
              nowMs
            )
          );
        }
        for (const note of notificationRows(
          this.sql,
          actorId,
          op,
          prepared.fields,
          rowBefore,
          Math.floor(nowMs / 1000)
        )) {
          logged.push(
            this.logAndApply(
              actorId,
              crypto.randomUUID(),
              SERVER_CLIENT_ID,
              "create",
              "notification",
              crypto.randomUUID(),
              { ...note.fields, actor_id: shownActor },
              note.projectId,
              note.receiverId,
              op.ts,
              nowMs
            )
          );
        }
        for (const activity of [
          ...activityRows(this.sql, actorId, op, prepared.fields, rowBefore, Math.floor(nowMs / 1000)),
          ...leaving,
        ]) {
          logged.push(
            this.logAndApply(
              actorId,
              crypto.randomUUID(),
              SERVER_CLIENT_ID,
              "create",
              "work_item_activity",
              crypto.randomUUID(),
              { ...activity.fields, actor_id: shownActor },
              activity.projectId,
              activity.ownerId,
              op.ts,
              nowMs
            )
          );
        }
        if (op.entity === "project" && op.type === "create") {
          for (const row of projectCreationRows(op.entityId, actorId, Math.floor(nowMs / 1000))) {
            logged.push(
              this.logAndApply(
                actorId,
                crypto.randomUUID(),
                SERVER_CLIENT_ID,
                "create",
                row.entity,
                crypto.randomUUID(),
                row.fields,
                op.entityId,
                null,
                op.ts,
                nowMs
              )
            );
          }
        }
      });
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) {
        return { kind: "rejected", status: 409, code: "name_taken" };
      }
      throw error;
    }

    const ops = logged.map((row) => {
      const audience = audienceOf(this.sql, row.entity, row.project_id, row.owner_id, row.entity_id);
      if (row.op_id === op.id) for (const userId of before) audience.add(userId);
      return { op: toCommitted(row), audience };
    });

    // Automation rules react to the change. Each action is an ordinary operation made with the
    // rule creator's permissions, so it passes the same checks as that person's own change.
    runAutomations(
      this.sql,
      op,
      prepared.fields,
      rowBefore,
      Math.floor(nowMs / 1000),
      this.automationCommitter(ops),
      automation
    );

    return { kind: "committed", ops, resync: prepared.resync };
  }

  /** Runs the scheduled loops that are due; returns what they committed. */
  runScheduledAutomations(nowMs: number): TCommitted[] {
    const ops: TCommitted[] = [];
    runScheduledAutomations(this.sql, nowMs, this.automationCommitter(ops));
    return ops;
  }

  /**
   * Commits an automation's action with the rights of the rule's creator, collecting what was
   * committed in `ops`. The history names the automation, not that person.
   */
  private automationCommitter(ops: TCommitted[]): TCommitAction {
    return (ruleActorId, action, next) => {
      if (action.entity === "notification") {
        // Notifications are server-made; automation.ts checked the receiver may see the item.
        const projectId = String(action.fields.project_id);
        const receiverId = String(action.fields.receiver_id);
        ops.push(
          this.commitSystem(
            ruleActorId,
            "notification",
            "create",
            action.entityId,
            action.fields,
            projectId,
            receiverId
          )
        );
        return { ok: true };
      }
      const result = this.commit(
        ruleActorId,
        { ...action, id: crypto.randomUUID(), clientId: SERVER_CLIENT_ID, ts: Date.now() },
        next,
        AUTOMATION_ACTOR
      );
      if (result.kind === "committed") {
        ops.push(...result.ops);
        return { ok: true };
      }
      return { ok: false, code: result.kind === "rejected" ? result.code : "duplicate" };
    };
  }

  /**
   * Operations the server makes on its own behalf (for example removing a departing workspace
   * member from every project). They skip permission checks but are logged and broadcast normally.
   */
  commitSystem(
    actorId: string,
    entity: TEntity,
    type: TOpType,
    entityId: string,
    fields: Record<string, unknown>,
    projectId: string | null,
    /** Whose row it is, where visibility depends on it (a private page's owner). */
    ownerId: string | null = null
  ): TCommitted {
    const nowMs = Date.now();
    const before = type === "create" ? new Set<string>() : audienceOf(this.sql, entity, projectId, ownerId, entityId);
    let row!: TLogRow;
    this.storage.transactionSync(() => {
      row = this.logAndApply(
        actorId,
        crypto.randomUUID(),
        SERVER_CLIENT_ID,
        type,
        entity,
        entityId,
        fields,
        projectId,
        ownerId,
        nowMs,
        nowMs
      );
    });
    const audience = audienceOf(this.sql, entity, projectId, ownerId, entityId);
    for (const userId of before) audience.add(userId);
    return { op: toCommitted(row), audience };
  }

  private logAndApply(
    actorId: string,
    opId: string,
    clientId: string,
    type: TOpType,
    entity: TEntity,
    entityId: string,
    fields: Record<string, unknown>,
    projectId: string | null,
    ownerId: string | null,
    clientTs: number,
    serverTs: number
  ): TLogRow {
    applyCommitted(this.sql, { type, entity, entityId, fields });
    const row = this.sql
      .exec(
        `INSERT INTO oplog (op_id, client_id, actor_id, type, entity, entity_id, project_id, owner_id, fields, client_ts, server_ts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        opId,
        clientId,
        actorId,
        type,
        entity,
        entityId,
        projectId,
        ownerId,
        JSON.stringify(fields),
        Math.trunc(clientTs),
        serverTs
      )
      .toArray()[0] as unknown as TLogRow;
    return row;
  }

  private rejection(error: unknown): TCommitResult {
    if (error instanceof Rejection) return { kind: "rejected", status: error.status, code: error.code };
    if (error instanceof InvalidField)
      return { kind: "rejected", status: 400, code: "invalid_field", field: error.field };
    throw error;
  }

  /** Logged operations after `afterSeq` that the user may see, oldest first. */
  opsSince(userId: string, afterSeq: number, limit: number): TCommittedOp[] {
    const rows = this.sql
      .exec("SELECT * FROM oplog WHERE seq > ? ORDER BY seq LIMIT ?", afterSeq, limit)
      .toArray() as unknown as TLogRow[];
    // Nothing changes while a page is read, so rows alike in every input get one answer. Only docs
    // and views are judged by their own row; everything else by project and owner.
    const answers = new Map<string, boolean>();
    return rows
      .filter((row) => {
        const own = row.entity === "page" || row.entity === "view" ? row.entity_id : "";
        const key = JSON.stringify([row.type === "delete", row.entity, row.project_id, row.owner_id, own]);
        let visible = answers.get(key);
        if (visible === undefined) {
          visible = mayReplay(this.sql, userId, row.type, row.entity, row.project_id, row.owner_id, row.entity_id);
          answers.set(key, visible);
        }
        return visible;
      })
      .map(toCommitted);
  }

  /** Lowest seq in a page of opsSince (to keep paging even when every row was filtered out). */
  lastSeqOfPage(afterSeq: number, limit: number): number {
    const row = this.sql
      .exec("SELECT max(seq) AS s FROM (SELECT seq FROM oplog WHERE seq > ? ORDER BY seq LIMIT ?)", afterSeq, limit)
      .toArray()[0];
    return Number(row?.s ?? afterSeq);
  }

  /** Drops logged operations older than the retention window. Clients that far behind resync. */
  compact(nowMs = Date.now()) {
    // Always keep the newest entry so seq numbering never restarts.
    this.sql.exec(
      "DELETE FROM oplog WHERE server_ts < ? AND seq < (SELECT max(seq) FROM oplog)",
      nowMs - OPLOG_RETENTION_MS
    );
  }
}
