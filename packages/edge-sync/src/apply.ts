// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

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
  cycle: "cycles",
  module: "modules",
  section: "sections",
  view: "views",
  notification: "notifications",
  time_entry: "time_entries",
  goal: "goals",
  goal_metric: "goal_metrics",
  idea: "ideas",
  board: "boards",
  board_card: "board_cards",
  budget: "budgets",
  cost_rate: "cost_rates",
  expense: "expenses",
  agile_config: "agile_configs",
  agile_item: "agile_items",
  agile_change: "agile_changes",
  vote: "votes",
  agile_snapshot: "agile_snapshots",
  agile_integration: "agile_integrations",
  agile_delivery: "agile_deliveries",
  work_item_relation: "work_item_relations",
  work_item_activity: "work_item_activities",
  work_item_link: "work_item_links",
  work_item_attachment: "work_item_attachments",
  work_item_subscription: "work_item_subscriptions",
  estimate: "estimates",
  estimate_point: "estimate_points",
  intake_item: "intake_items",
  page: "pages",
  favorite: "favorites",
  automation_rule: "automation_rules",
  reaction: "reactions",
  checklist_item: "checklist_items",
  recurring_work_item: "recurring_work_items",
};

/** Table names, children first: the order to delete in. */
export const TABLES_CHILDREN_FIRST = [
  "reactions",
  "automation_rules",
  "recurring_work_items",
  "agile_deliveries",
  "agile_integrations",
  "agile_snapshots",
  "votes",
  "agile_changes",
  "agile_items",
  "agile_configs",
  "expenses",
  "cost_rates",
  "budgets",
  "board_cards",
  "boards",
  "ideas",
  "goal_metrics",
  "goals",
  "time_entries",
  "favorites",
  "notifications",
  "comments",
  "work_item_relations",
  "work_item_activities",
  "work_item_links",
  "checklist_items",
  "work_item_attachments",
  "work_item_subscriptions",
  "intake_items",
  "pages",
  "views",
  "work_items",
  "estimate_points",
  "estimates",
  "cycles",
  "modules",
  "sections",
  "labels",
  "states",
  "project_members",
  "projects",
];

/**
 * Writes a committed operation into tables named `${prefix}${table}`. Cascades are deterministic:
 * - deleting a project deletes everything in it;
 * - deleting a work item deletes its comments, notifications, time entries, relations, activity,
 *   links, checklist items, attachment records, subscriptions and intake record, detaches its
 *   children, removes it from goals and unlinks ideas and board cards made into it; its agile
 *   details, history and votes go, and work items in it as an epic leave it;
 * - deleting a goal deletes its key results and unlinks its ideas;
 * - deleting a label or a module removes it from work items;
 * - deleting a cycle takes its work items out of it;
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
    // A favourite of something deleted goes with it.
    if (FAVOURABLE.has(op.entity)) sql.exec(`DELETE FROM ${t("favorites")} WHERE entity_identifier = ?`, op.entityId);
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

const FAVOURABLE = new Set<TEntity>(["project", "cycle", "module", "view", "page", "work_item"]);

const cascadeDelete = (sql: TSqlLike, entity: TEntity, entityId: string, t: (name: string) => string) => {
  switch (entity) {
    case "project":
      // Relations from other projects to this project's work items go too.
      sql.exec(
        `DELETE FROM ${t("work_item_relations")} WHERE related_id IN (SELECT id FROM ${t("work_items")} WHERE project_id = ?)`,
        entityId
      );
      for (const child of TABLES_CHILDREN_FIRST.slice(0, -1)) {
        sql.exec(`DELETE FROM ${t(child)} WHERE project_id = ?`, entityId);
      }
      return;
    case "estimate":
      sql.exec(
        `UPDATE ${t("work_items")} SET estimate_point = NULL
         WHERE estimate_point IN (SELECT id FROM ${t("estimate_points")} WHERE estimate_id = ?)`,
        entityId
      );
      sql.exec(`DELETE FROM ${t("estimate_points")} WHERE estimate_id = ?`, entityId);
      sql.exec(`UPDATE ${t("projects")} SET estimate = NULL WHERE estimate = ?`, entityId);
      return;
    case "favorite":
      // A folder takes its favourites with it, as in Plane.
      sql.exec(`DELETE FROM ${t("favorites")} WHERE parent_id = ?`, entityId);
      return;
    case "page":
      // Sub-pages of a deleted page move up to the top level.
      sql.exec(`UPDATE ${t("pages")} SET parent_id = NULL WHERE parent_id = ?`, entityId);
      return;
    case "estimate_point":
      sql.exec(`UPDATE ${t("work_items")} SET estimate_point = NULL WHERE estimate_point = ?`, entityId);
      return;
    case "section":
      // Deleting a section leaves its work items in place, moved to the "Unsectioned" group.
      sql.exec(`UPDATE ${t("work_items")} SET section_id = NULL WHERE section_id = ?`, entityId);
      return;
    case "comment":
      sql.exec(`UPDATE ${t("comments")} SET parent_id = NULL WHERE parent_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("reactions")} WHERE comment_id = ?`, entityId);
      return;
    case "work_item":
      sql.exec(`DELETE FROM ${t("reactions")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("comments")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("notifications")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("work_item_relations")} WHERE work_item_id = ? OR related_id = ?`, entityId, entityId);
      sql.exec(`DELETE FROM ${t("work_item_activities")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("work_item_links")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("checklist_items")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("work_item_attachments")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("work_item_subscriptions")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("intake_items")} WHERE work_item_id = ?`, entityId);
      sql.exec(
        `UPDATE ${t("intake_items")} SET duplicate_to = NULL, status = -2 WHERE duplicate_to = ? AND status = 2`,
        entityId
      );
      sql.exec(`UPDATE ${t("intake_items")} SET duplicate_to = NULL WHERE duplicate_to = ?`, entityId);
      sql.exec(`DELETE FROM ${t("time_entries")} WHERE work_item_id = ?`, entityId);
      sql.exec(`UPDATE ${t("work_items")} SET parent_id = NULL WHERE parent_id = ?`, entityId);
      sql.exec(`UPDATE ${t("ideas")} SET work_item_id = NULL WHERE work_item_id = ?`, entityId);
      sql.exec(`UPDATE ${t("board_cards")} SET work_item_id = NULL WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("agile_items")} WHERE id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("agile_changes")} WHERE work_item_id = ?`, entityId);
      sql.exec(`DELETE FROM ${t("votes")} WHERE work_item_id = ?`, entityId);
      removeFromList(sql, t("agile_items"), "epic_ids", entityId);
      removeFromList(sql, t("goals"), "work_item_ids", entityId);
      return;
    case "goal":
      sql.exec(`DELETE FROM ${t("goal_metrics")} WHERE goal_id = ?`, entityId);
      sql.exec(`UPDATE ${t("ideas")} SET goal_id = NULL WHERE goal_id = ?`, entityId);
      return;
    case "label":
      removeFromList(sql, t("work_items"), "label_ids", entityId);
      return;
    case "module":
      removeFromList(sql, t("work_items"), "module_ids", entityId);
      return;
    case "cycle":
      sql.exec(`UPDATE ${t("work_items")} SET cycle_id = NULL WHERE cycle_id = ?`, entityId);
      return;
    case "agile_integration":
      sql.exec(`DELETE FROM ${t("agile_deliveries")} WHERE integration_id = ?`, entityId);
      return;
    case "project_member": {
      const member = sql
        .exec(`SELECT user_id, project_id FROM ${t("project_members")} WHERE id = ?`, entityId)
        .toArray()[0];
      if (member) {
        const userId = String(member.user_id);
        const projectId = String(member.project_id);
        sql.exec(
          `UPDATE ${t("work_items")} SET assignee_ids = (
             SELECT coalesce(json_group_array(value), '[]') FROM json_each(${t("work_items")}.assignee_ids) WHERE value <> ?
           ) WHERE project_id = ? AND EXISTS (SELECT 1 FROM json_each(${t("work_items")}.assignee_ids) WHERE value = ?)`,
          userId,
          projectId,
          userId
        );
        sql.exec(`UPDATE ${t("modules")} SET lead_id = NULL WHERE project_id = ? AND lead_id = ?`, projectId, userId);
        sql.exec(
          `UPDATE ${t("modules")} SET member_ids = (
             SELECT coalesce(json_group_array(value), '[]') FROM json_each(${t("modules")}.member_ids) WHERE value <> ?
           ) WHERE project_id = ? AND EXISTS (SELECT 1 FROM json_each(${t("modules")}.member_ids) WHERE value = ?)`,
          userId,
          projectId,
          userId
        );
      }
      return;
    }
    default:
      return;
  }
};

/** Removes an id from a JSON id-list column wherever it appears. */
const removeFromList = (sql: TSqlLike, table: string, column: string, id: string) => {
  sql.exec(
    `UPDATE ${table} SET ${column} = (
       SELECT coalesce(json_group_array(value), '[]') FROM json_each(${table}.${column}) WHERE value <> ?
     ) WHERE EXISTS (SELECT 1 FROM json_each(${table}.${column}) WHERE value = ?)`,
    id,
    id
  );
};
