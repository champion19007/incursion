// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Writing committed operations to SQLite. The server and every browser copy use this same code,
// so all copies reach the same state. Fields use the storage form: snake_case columns, flags as
// 0/1 and id lists as JSON text.

import type { TCommittedOp, TEntity, TRow } from "./types";

/** The subset of SQLite used here. Durable Object SqlStorage fits it directly. */
export interface TSqlLike {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
}

export const TABLE: Record<TEntity, string> = {
  project: "projects",
  project_member: "project_members",
  state: "states",
  label: "labels",
  work_item: "work_items",
  comment: "comments",
};

/** Table names, children first: the order to delete in. */
export const TABLES_CHILDREN_FIRST = ["comments", "work_items", "labels", "states", "project_members", "projects"];

/**
 * Writes a committed operation into tables named `${prefix}${table}`. Cascades are deterministic:
 * - deleting a project deletes everything in it;
 * - deleting a work item deletes its comments and detaches its children;
 * - deleting a label removes it from work items;
 * - making a state the default clears the previous default.
 */
export const applyCommitted = (
  sql: TSqlLike,
  op: Pick<TCommittedOp, "type" | "entity" | "entityId" | "fields">,
  prefix = ""
) => {
  const t = (name: string) => `${prefix}${name}`;
  const table = t(TABLE[op.entity]);
  const fields = op.fields as TRow;
  if (op.type === "create") {
    const columns = ["id", ...Object.keys(fields)];
    sql.exec(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      op.entityId,
      ...Object.values(fields)
    );
  } else if (op.type === "update") {
    const columns = Object.keys(fields);
    if (columns.length > 0) {
      sql.exec(
        `UPDATE ${table} SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
        ...Object.values(fields),
        op.entityId
      );
    }
  } else {
    cascadeDelete(sql, op.entity, op.entityId, t);
    sql.exec(`DELETE FROM ${table} WHERE id = ?`, op.entityId);
  }
  if (op.entity === "state" && fields.is_default === 1) {
    const projectId = sql
      .exec(`SELECT project_id FROM ${t("states")} WHERE id = ?`, op.entityId)
      .toArray()[0]?.project_id;
    sql.exec(`UPDATE ${t("states")} SET is_default = 0 WHERE project_id = ? AND id <> ?`, projectId, op.entityId);
  }
};

const cascadeDelete = (sql: TSqlLike, entity: TEntity, entityId: string, t: (name: string) => string) => {
  switch (entity) {
    case "project":
      for (const child of TABLES_CHILDREN_FIRST.slice(0, -1)) {
        sql.exec(`DELETE FROM ${t(child)} WHERE project_id = ?`, entityId);
      }
      return;
    case "work_item":
      sql.exec(`DELETE FROM ${t("comments")} WHERE work_item_id = ?`, entityId);
      sql.exec(`UPDATE ${t("work_items")} SET parent_id = NULL WHERE parent_id = ?`, entityId);
      return;
    case "label":
      sql.exec(
        `UPDATE ${t("work_items")} SET label_ids = (
           SELECT coalesce(json_group_array(value), '[]') FROM json_each(${t("work_items")}.label_ids) WHERE value <> ?
         ) WHERE EXISTS (SELECT 1 FROM json_each(${t("work_items")}.label_ids) WHERE value = ?)`,
        entityId,
        entityId
      );
      return;
    default:
      return;
  }
};
