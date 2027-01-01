// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The sync operation format, shared by the server (apps/edge) and the browser client.
// The format is frozen, because older open tabs still use it (docs/architecture.md). Add
// entities and optional fields instead.

export const ENTITIES = [
  "project",
  "project_member",
  "state",
  "label",
  "work_item",
  "comment",
  "cycle",
  "module",
  "section",
  "view",
  "notification",
  "time_entry",
  "goal",
  "goal_metric",
  "idea",
  "board",
  "board_card",
  "budget",
  "cost_rate",
  "expense",
  "agile_config",
  "agile_item",
  "agile_change",
  "vote",
  "agile_snapshot",
  "agile_integration",
  "agile_delivery",
  "work_item_relation",
  "work_item_activity",
  "work_item_link",
  "work_item_attachment",
  "work_item_subscription",
  "estimate",
  "estimate_point",
  "intake_item",
  "page",
  "favorite",
  "automation_rule",
  "reaction",
  "checklist_item",
  "recurring_work_item",
] as const;
export type TEntity = (typeof ENTITIES)[number];
export type TOpType = "create" | "update" | "delete";

/** A change proposed by a client. The server validates it, applies it, numbers it and broadcasts it. */
export type TOperation = {
  /** Client-generated UUID. Idempotency key: resending the same id never applies twice. */
  id: string;
  /** The sending device/tab (same as the WebSocket hello clientId). */
  clientId: string;
  type: TOpType;
  entity: TEntity;
  /** Client-generated UUID for create; the target's id for update/delete. */
  entityId: string;
  /** create: initial fields; update: only the changed fields; delete: {}. */
  fields: Record<string, unknown>;
  /** Client clock in ms. Informational only: order is the server's seq. */
  ts: number;
  /** The last seq the client had when it made this change: what the person was looking at. */
  baseSeq?: number;
};

/** An operation as the server committed it: fields normalised and server-assigned values added. */
export type TCommittedOp = TOperation & {
  seq: number;
  actorId: string;
  serverTs: number;
  /** Project the entity belongs to (null for workspace-level entities). Used for visibility. */
  projectId: string | null;
};

export type TRow = Record<string, unknown>;

/** A full reload: every row the user may see and the seq it reflects. */
export type TSnapshot = { schemaVersion: number; seq: number; entities: Partial<Record<TEntity, TRow[]>> };

export const MAX_OPS_PER_BATCH = 100;
/** Catch-up messages carry at most this many ops each. */
export const CATCH_UP_CHUNK = 500;
