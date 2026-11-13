// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Agile report snapshots (Django: agile_operations.py `capture`): each day, the totals of a
// project and of each of its cycles that is not archived. The burndown reads them. Only the
// server writes them: the daily alarm, and a person asking for today's to be recorded now.

import { agileSnapshotId, agileTotals, TOTALS_SELECT, type TSqlLike } from "@plane/edge-sync";
import { canAddPlanningItem } from "../permissions";
import { one, projectRole, reject, Rejection, rowOf, utcDate, type TFieldSpec, type TPrepared } from "./rows";
import type { TOperation, TRow } from "./types";
import { finite, id, nullable } from "./validate";

export const SNAPSHOT_FIELDS: Record<"agile_snapshot", Record<string, TFieldSpec>> = {
  // A request to record today's snapshot now: the server works out the rest.
  agile_snapshot: {
    project_id: { parse: id, createOnly: true },
    captured_at: { parse: nullable(finite) },
  },
};

type TWrite = { type: "create" | "update"; entityId: string; fields: TRow };

/** Today's snapshot rows for a project: the project itself first, then each open cycle. */
export const snapshotWrites = (
  sql: TSqlLike,
  projectId: string,
  day: string,
  actorId: string,
  nowSeconds: number
): TWrite[] => {
  const config = one(sql, "SELECT estimation_roles FROM agile_configs WHERE project_id = ?", projectId);
  let roleIds: string[] = [];
  try {
    roleIds = (JSON.parse(String(config?.estimation_roles ?? "[]")) as { id: string }[]).map((role) => role.id);
  } catch {
    roleIds = [];
  }
  // Archived work is left out of every total (Django: visible_items).
  const items = sql.exec(`${TOTALS_SELECT} WHERE w.project_id = ? AND w.archived_at IS NULL`, projectId).toArray();
  const cycles = sql
    .exec("SELECT id FROM cycles WHERE project_id = ? AND archived_at IS NULL ORDER BY created_at, id", projectId)
    .toArray();
  const scopes = [
    { scope: "project", scopeId: projectId, items },
    ...cycles.map((cycle) => ({
      scope: String(cycle.id),
      scopeId: String(cycle.id),
      items: items.filter((item) => item.cycle_id === cycle.id),
    })),
  ];
  return scopes.map(({ scope, scopeId, items: inScope }) => {
    const entityId = agileSnapshotId(scopeId, day);
    const totals = JSON.stringify(agileTotals(inScope, roleIds));
    return one(sql, "SELECT 1 FROM agile_snapshots WHERE id = ?", entityId)
      ? { type: "update", entityId, fields: { totals, captured_at: nowSeconds, updated_at: nowSeconds } }
      : {
          type: "create",
          entityId,
          fields: {
            project_id: projectId,
            day,
            scope,
            totals,
            captured_at: nowSeconds,
            created_by: actorId,
            created_at: nowSeconds,
            updated_at: nowSeconds,
          },
        };
  });
};

type TInput = {
  sql: TSqlLike;
  actorId: string;
  op: TOperation;
  fields: TRow;
  existing: TRow | undefined;
  nowSeconds: number;
};

/**
 * "Record now" (Django: POST reports): any project admin or member may ask; the server records
 * today's totals for the project and its cycles. The operation names today's project snapshot.
 */
export const prepareSnapshot = ({ sql, actorId, op, fields, existing, nowSeconds }: TInput): TPrepared => {
  const projectId = String(existing?.project_id ?? fields.project_id ?? "");
  if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
  reject(canAddPlanningItem(projectRole(sql, actorId, projectId)));
  if (op.type === "delete") throw new Rejection(400, "snapshot_not_deletable");
  // Only today's snapshot can be recorded, and only by its own id.
  if (op.entityId !== agileSnapshotId(projectId, utcDate(nowSeconds))) throw new Rejection(400, "snapshot_day");
  const [own, ...cycles] = snapshotWrites(sql, projectId, utcDate(nowSeconds), actorId, nowSeconds);
  return {
    fields: own!.fields,
    projectId,
    ownerId: null,
    resync: [],
    followUps: cycles.map((write) => ({
      type: write.type,
      entity: "agile_snapshot",
      entityId: write.entityId,
      fields: write.fields,
    })),
  };
};
