// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Work item activity (Django: issue_activities). After a change is applied, the server writes one
// row per thing that changed, in the shape the screens read, so the work item's feed reads "Alice set the
// state to Done" or "Bob added the label Design". Values are the names at the time of the change,
// so the feed stays readable after something is renamed or deleted.

import { rowOf, type TRow, type TSqlLike } from "./model";
import type { TOperation } from "./types";

export type TActivityRow = { projectId: string; ownerId: string; fields: TRow };

const ids = (value: unknown): string[] => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const nameOf = (sql: TSqlLike, table: string, column: string, id: unknown) =>
  id ? String(sql.exec(`SELECT ${column} FROM ${table} WHERE id = ?`, id).toArray()[0]?.[column] ?? "") : "";

const memberName = (sql: TSqlLike, userId: string) =>
  userId === "automation"
    ? "Automation"
    : String(sql.exec("SELECT display_name FROM members WHERE user_id = ?", userId).toArray()[0]?.display_name ?? "");

/** "WEB-12" for a work item id, or "" when it is gone. */
const reference = (sql: TSqlLike, itemId: unknown) => {
  if (!itemId) return "";
  const row = sql
    .exec(
      "SELECT p.identifier, w.sequence_id FROM work_items w JOIN projects p ON p.id = w.project_id WHERE w.id = ?",
      itemId
    )
    .toArray()[0];
  return row ? `${String(row.identifier)}-${String(row.sequence_id)}` : "";
};

/** Simple fields: the feed's field name, and how to show a stored value. */
const SIMPLE: Record<string, { field: string; show: (sql: TSqlLike, value: unknown) => string }> = {
  name: { field: "name", show: (_sql, value) => String(value ?? "") },
  priority: { field: "priority", show: (_sql, value) => String(value ?? "") },
  start_date: { field: "start_date", show: (_sql, value) => String(value ?? "") },
  target_date: { field: "target_date", show: (_sql, value) => String(value ?? "") },
  state_id: { field: "state", show: (sql, value) => nameOf(sql, "states", "name", value) },
  parent_id: { field: "parent", show: (sql, value) => reference(sql, value) },
};

/** Lists where each added or removed entry is its own row. */
const LISTS: Record<string, { field: string; show: (sql: TSqlLike, id: string) => string }> = {
  assignee_ids: { field: "assignees", show: (sql, id) => memberName(sql, id) },
  label_ids: { field: "labels", show: (sql, id) => nameOf(sql, "labels", "name", id) },
};

const RELATION_REVERSE: Record<string, string> = {
  blocked_by: "blocking",
  duplicate: "duplicate",
  relates_to: "relates_to",
};

/**
 * What the history says when someone leaves a project: their work items there lose them as assignee.
 * Call before the membership is deleted, while the items still name them.
 */
export const leavingRows = (
  sql: TSqlLike,
  actorId: string,
  member: TRow | undefined,
  nowSeconds: number
): TActivityRow[] => {
  if (!member) return [];
  const userId = String(member.user_id);
  const name = memberName(sql, userId);
  return sql
    .exec(
      `SELECT id, project_id, created_by FROM work_items
       WHERE project_id = ? AND EXISTS (SELECT 1 FROM json_each(assignee_ids) WHERE value = ?)`,
      member.project_id,
      userId
    )
    .toArray()
    .map((item) => ({
      projectId: String(item.project_id),
      ownerId: String(item.created_by),
      fields: {
        project_id: String(item.project_id),
        work_item_id: String(item.id),
        actor_id: actorId,
        verb: "updated",
        field: "assignees",
        old_value: name,
        new_value: "",
        old_identifier: userId,
        new_identifier: null,
        created_by: actorId,
        created_at: nowSeconds,
        updated_at: nowSeconds,
      },
    }));
};

/**
 * Activity rows for a committed operation. Call after the operation is applied; `before` is the
 * row as it was (undefined for creates).
 */
export const activityRows = (
  sql: TSqlLike,
  actorId: string,
  op: Pick<TOperation, "type" | "entity" | "entityId">,
  fields: TRow,
  before: TRow | undefined,
  nowSeconds: number
): TActivityRow[] => {
  const out: TActivityRow[] = [];
  const add = (
    itemId: string,
    change: {
      verb: string;
      field: string | null;
      old_value?: string;
      new_value?: string;
      old_identifier?: string | null;
      new_identifier?: string | null;
    }
  ) => {
    const item = rowOf(sql, "work_item", itemId);
    if (!item) return;
    out.push({
      projectId: String(item.project_id),
      ownerId: String(item.created_by),
      fields: {
        project_id: String(item.project_id),
        work_item_id: itemId,
        actor_id: actorId,
        verb: change.verb,
        field: change.field,
        old_value: change.old_value ?? "",
        new_value: change.new_value ?? "",
        old_identifier: change.old_identifier ?? null,
        new_identifier: change.new_identifier ?? null,
        created_by: actorId,
        created_at: nowSeconds,
        updated_at: nowSeconds,
      },
    });
  };

  if (op.entity === "work_item" && op.type === "create") {
    add(op.entityId, { verb: "created", field: null });
    return out;
  }

  if (op.entity === "work_item" && op.type === "update" && before) {
    const itemId = op.entityId;
    for (const [key, spec] of Object.entries(SIMPLE)) {
      if (!(key in fields) || (fields[key] ?? null) === (before[key] ?? null)) continue;
      add(itemId, {
        verb: "updated",
        field: spec.field,
        old_value: spec.show(sql, before[key]),
        new_value: spec.show(sql, fields[key]),
        old_identifier: before[key] === null || before[key] === undefined ? null : String(before[key]),
        new_identifier: fields[key] === null || fields[key] === undefined ? null : String(fields[key]),
      });
    }
    if ("estimate_point" in fields && (fields.estimate_point ?? null) !== (before.estimate_point ?? null)) {
      // The feed names the field after the estimate system's type: estimate_points, estimate_categories, estimate_time.
      const pointId = fields.estimate_point ?? before.estimate_point;
      const type = sql
        .exec("SELECT e.type FROM estimate_points p JOIN estimates e ON e.id = p.estimate_id WHERE p.id = ?", pointId)
        .toArray()[0]?.type;
      add(itemId, {
        verb: "updated",
        field: `estimate_${String(type ?? "points")}`,
        old_value: nameOf(sql, "estimate_points", "value", before.estimate_point),
        new_value: nameOf(sql, "estimate_points", "value", fields.estimate_point),
        old_identifier: before.estimate_point ? String(before.estimate_point) : null,
        new_identifier: fields.estimate_point ? String(fields.estimate_point) : null,
      });
    }
    if ("description_html" in fields && fields.description_html !== before.description_html) {
      add(itemId, { verb: "updated", field: "description" });
    }
    for (const [key, spec] of Object.entries(LISTS)) {
      if (!(key in fields)) continue;
      const was = new Set(ids(before[key]));
      const now = new Set(ids(fields[key]));
      for (const id of now) {
        if (!was.has(id))
          add(itemId, { verb: "updated", field: spec.field, new_value: spec.show(sql, id), new_identifier: id });
      }
      for (const id of was) {
        if (!now.has(id))
          add(itemId, { verb: "updated", field: spec.field, old_value: spec.show(sql, id), old_identifier: id });
      }
    }
    if ("cycle_id" in fields && (fields.cycle_id ?? null) !== (before.cycle_id ?? null)) {
      const oldName = nameOf(sql, "cycles", "name", before.cycle_id);
      const newName = nameOf(sql, "cycles", "name", fields.cycle_id);
      add(itemId, {
        verb: !before.cycle_id ? "created" : !fields.cycle_id ? "deleted" : "updated",
        field: "cycles",
        old_value: oldName,
        new_value: newName,
        old_identifier: before.cycle_id ? String(before.cycle_id) : null,
        new_identifier: fields.cycle_id ? String(fields.cycle_id) : null,
      });
    }
    if ("module_ids" in fields) {
      const was = new Set(ids(before.module_ids));
      const now = new Set(ids(fields.module_ids));
      for (const id of now) {
        if (!was.has(id)) {
          add(itemId, {
            verb: "created",
            field: "modules",
            new_value: nameOf(sql, "modules", "name", id),
            new_identifier: id,
          });
        }
      }
      for (const id of was) {
        if (!now.has(id)) {
          add(itemId, {
            verb: "deleted",
            field: "modules",
            old_value: nameOf(sql, "modules", "name", id),
            old_identifier: id,
          });
        }
      }
    }
    return out;
  }

  if (op.entity === "work_item_link") {
    const link = op.type === "delete" ? before : { ...before, ...fields };
    if (!link) return out;
    const itemId = String(link.work_item_id);
    if (op.type === "create") add(itemId, { verb: "created", field: "link", new_value: String(link.url) });
    if (op.type === "delete") add(itemId, { verb: "deleted", field: "link", old_value: String(link.url) });
    if (op.type === "update" && "url" in fields && fields.url !== before?.url) {
      add(itemId, {
        verb: "updated",
        field: "link",
        old_value: String(before?.url ?? ""),
        new_value: String(fields.url),
      });
    }
    return out;
  }

  // The feed reads an intake decision from the verb: "1" accepted, "-1" declined, and so on.
  if (op.entity === "intake_item" && op.type === "update" && "status" in fields && fields.status !== before?.status) {
    add(String(before?.work_item_id), { verb: String(fields.status), field: "intake" });
    return out;
  }

  if (op.entity === "work_item_attachment" && op.type !== "update") {
    const attachment = op.type === "create" ? fields : before;
    if (!attachment) return out;
    add(String(attachment.work_item_id), {
      verb: op.type === "create" ? "created" : "deleted",
      field: "attachment",
      ...(op.type === "create" ? { new_value: String(attachment.name) } : { old_value: String(attachment.name) }),
    });
    return out;
  }

  // A relation shows on both work items, each from its own side.
  if (op.entity === "work_item_relation" && op.type !== "update") {
    const relation = op.type === "create" ? fields : before;
    if (!relation) return out;
    const itemId = String(relation.work_item_id);
    const relatedId = String(relation.related_id);
    const type = String(relation.relation_type);
    const sides: [string, string, string][] = [
      [itemId, relatedId, type],
      [relatedId, itemId, RELATION_REVERSE[type] ?? type],
    ];
    for (const [on, other, field] of sides) {
      const otherRef = reference(sql, other);
      add(
        on,
        op.type === "create"
          ? { verb: "updated", field, new_value: otherRef, new_identifier: other }
          : { verb: "updated", field, old_value: otherRef, old_identifier: other }
      );
    }
  }
  return out;
};
