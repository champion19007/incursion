// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Moving a work item, with everything beneath it, to another project (Django:
// app/views/agile_transfer.py). A client asks for it by updating the work item's project_id and
// nothing else.
//
// Who may see a row is decided by the project its operation is logged under, so the work is
// deleted in the source project and created again, with the same ids, in the target. One
// transaction; every browser, connected now or catching up later, ends with the right rows.
// Deleting also does what Django does by hand: ideas and board cards lose their link, goals and
// epic links drop the item, and its sprint, modules and notifications go.

import type { TSqlLike } from "@plane/edge-sync";
import { canSeeView, ROLE } from "../permissions";
import { one, pageActorAccess, pageShare, projectRole, Rejection, rowOf, workspaceRole, type TPrepared } from "./rows";
import type { TOperation, TRow } from "./types";
import { InvalidField } from "./validate";

const MAX_ITEMS = 100;
// ponytail: the confirmation is one WebSocket message (1 MiB on Workers). Work this large is
// refused; send the confirmation in batches if that ever gets in the way.
const MAX_CHARS = 512 * 1024;
/** Planning properties copied to the target's configuration, and how many it may hold. */
const SCHEMA_LIMITS = [
  ["lanes", 30],
  ["estimation_roles", 20],
  ["custom_fields", 30],
  ["severities", 30],
  ["issue_types", 30],
] as const;

type TFollowUp = NonNullable<TPrepared["followUps"]>[number];
type TOption = { id: string };

const list = <T>(value: unknown): T[] => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
};

/** The same value whatever order its keys were written in. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .toSorted(([a], [b]) => a.localeCompare(b))
            .map(([key, inner]) => [key, canonical(inner)])
        )
      : value;

const without = (row: TRow, ...keys: string[]) =>
  Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

export const prepareTransfer = (
  sql: TSqlLike,
  actorId: string,
  op: TOperation,
  root: TRow,
  nowSeconds: number
): TPrepared => {
  if (Object.keys(op.fields).length !== 1) throw new InvalidField("project_id", "a transfer changes nothing else");
  const sourceId = String(root.project_id);
  const targetId = String(op.fields.project_id);
  if (targetId === sourceId) throw new Rejection(400, "transfer_same_project");
  const target = rowOf(sql, "project", targetId);
  if (!target || target.archived_at !== null) throw new Rejection(404, "project_not_found");
  if (projectRole(sql, actorId, sourceId) !== ROLE.ADMIN || projectRole(sql, actorId, targetId) !== ROLE.ADMIN) {
    throw new Rejection(403, "transfer_needs_admin");
  }
  if (root.archived_at !== null) throw new Rejection(404, "work_item_not_found");

  // The item and everything beneath it in its project, parents before children.
  const items = [root];
  for (const item of items) {
    items.push(
      ...sql
        .exec("SELECT * FROM work_items WHERE project_id = ? AND parent_id = ? ORDER BY sequence_id", sourceId, item.id)
        .toArray()
    );
    if (items.length > MAX_ITEMS) throw new Rejection(400, "transfer_too_many");
  }
  if (items.some((item) => item.archived_at !== null)) throw new Rejection(400, "transfer_archived_descendants");
  const ids = items.map((item) => String(item.id));
  const creators = new Map(items.map((item) => [String(item.id), String(item.created_by)]));
  /** Rows on a work item are seen by whoever sees the item: their owner is its creator. */
  const ownerOf = (row: TRow) => creators.get(String(row.work_item_id)) ?? actorId;
  const marks = ids.map(() => "?").join(", ");
  const related = (table: string, column = "work_item_id") =>
    sql.exec(`SELECT * FROM ${table} WHERE ${column} IN (${marks}) ORDER BY created_at, id`, ...ids).toArray();
  if (related("time_entries").length > 0) throw new Rejection(400, "transfer_has_time");

  const stamp = { created_by: actorId, created_at: nowSeconds, updated_at: nowSeconds };
  const creates: TFollowUp[] = [];
  const createIn = (entity: TFollowUp["entity"], entityId: string, fields: TRow, ownerId?: string) =>
    creates.push({ type: "create", entity, entityId, fields, projectId: targetId, ...(ownerId ? { ownerId } : {}) });

  // The target's configuration gains the source's planning properties, so values keep their meaning.
  const sourceConfig = one(sql, "SELECT * FROM agile_configs WHERE project_id = ?", sourceId);
  if (sourceConfig) {
    const targetConfig = one(sql, "SELECT * FROM agile_configs WHERE project_id = ?", targetId);
    const merged: TRow = {};
    for (const [field, limit] of SCHEMA_LIMITS) {
      const values = new Map(list<TOption>(targetConfig?.[field]).map((value) => [value.id, value]));
      for (const value of list<TOption>(sourceConfig[field])) {
        const known = values.get(value.id);
        if (known && JSON.stringify(canonical(known)) !== JSON.stringify(canonical(value))) {
          throw new Rejection(400, "transfer_schema_conflict");
        }
        values.set(value.id, value);
      }
      if (values.size > limit) throw new Rejection(400, "transfer_schema_limit");
      merged[field] = JSON.stringify([...values.values()]);
    }
    if (!targetConfig) createIn("agile_config", crypto.randomUUID(), { project_id: targetId, ...merged, ...stamp });
    else if (SCHEMA_LIMITS.some(([field]) => merged[field] !== targetConfig[field])) {
      creates.push({
        entity: "agile_config",
        entityId: String(targetConfig.id),
        fields: { ...merged, version: Number(targetConfig.version) + 1, updated_at: nowSeconds },
        projectId: targetId,
      });
    }
  }

  // States and labels are matched by name in the target, and made there when missing.
  const matched = (table: "states" | "labels", entity: "state" | "label", extra: (from: TRow) => TRow) => {
    const byName = new Map(
      sql
        .exec(`SELECT id, name FROM ${table} WHERE project_id = ?`, targetId)
        .toArray()
        .map((row) => [String(row.name), String(row.id)])
    );
    let order = Number(
      one(sql, `SELECT coalesce(max(sort_order), 0) AS m FROM ${table} WHERE project_id = ?`, targetId)?.m
    );
    return (sourceRowId: unknown) => {
      const from = one(sql, `SELECT * FROM ${table} WHERE id = ?`, sourceRowId);
      if (!from) return undefined;
      const name = String(from.name);
      if (!byName.has(name)) {
        order += 65_535;
        const newId = crypto.randomUUID();
        createIn(entity, newId, {
          project_id: targetId,
          name,
          color: from.color,
          sort_order: order,
          ...extra(from),
          ...stamp,
        });
        byName.set(name, newId);
      }
      return byName.get(name);
    };
  };
  const stateIn = matched("states", "state", (from) => ({ state_group: from.state_group, is_default: 0 }));
  const labelIn = matched("labels", "label", () => ({}));
  const defaultState = one(sql, "SELECT id FROM states WHERE project_id = ? AND is_default = 1", targetId)?.id;

  const members = new Set(
    sql
      .exec("SELECT user_id FROM project_members WHERE project_id = ?", targetId)
      .toArray()
      .map((row) => String(row.user_id))
  );
  let sequence = Number(
    one(sql, "SELECT coalesce(max(sequence_id), 0) AS m FROM work_items WHERE project_id = ?", targetId)?.m
  );
  // Numbered in the order they were made, as Django does.
  const numbers = new Map<unknown, number>();
  for (const item of items.toSorted((a, b) => Number(a.sequence_id) - Number(b.sequence_id))) {
    sequence += 1;
    numbers.set(item.id, sequence);
  }

  for (const item of items) {
    const stateId = stateIn(item.state_id) ?? defaultState;
    if (stateId === undefined) throw new Rejection(400, "project_has_no_default_state");
    createIn(
      "work_item",
      String(item.id),
      {
        ...without(item, "id"),
        project_id: targetId,
        sequence_id: numbers.get(item.id),
        state_id: stateId,
        label_ids: JSON.stringify(list<string>(item.label_ids).map(labelIn).filter(Boolean)),
        // People, sprints and modules belong to a project: only the target's members stay assigned.
        assignee_ids: JSON.stringify(list<string>(item.assignee_ids).filter((userId) => members.has(userId))),
        cycle_id: null,
        module_ids: "[]",
        // Estimate points belong to the source project's estimate system.
        estimate_point: null,
        parent_id: item === root ? null : item.parent_id,
        updated_at: nowSeconds,
      },
      String(item.created_by)
    );
  }
  for (const row of related("agile_items", "id")) {
    createIn("agile_item", String(row.id), {
      ...without(row, "id"),
      project_id: targetId,
      backlog_order: null,
      sprint_order: null,
      kanban_order: null,
    });
  }
  for (const row of related("agile_changes")) {
    createIn("agile_change", String(row.id), { ...without(row, "id"), project_id: targetId });
  }
  for (const [entity, table] of [
    ["work_item_link", "work_item_links"],
    ["work_item_attachment", "work_item_attachments"],
    ["intake_item", "intake_items"],
    ["checklist_item", "checklist_items"],
  ] as const) {
    for (const row of related(table)) {
      createIn(entity, String(row.id), { ...without(row, "id"), project_id: targetId }, ownerOf(row));
    }
  }
  // Each person's own choice comes along; their row stays visible only to them.
  for (const row of related("work_item_subscriptions")) {
    creates.push({
      type: "create",
      entity: "work_item_subscription",
      entityId: String(row.id),
      fields: { ...without(row, "id"), project_id: targetId },
      projectId: targetId,
      ownerId: String(row.user_id),
    });
  }
  for (const row of related("work_item_activities")) {
    createIn("work_item_activity", String(row.id), { ...without(row, "id"), project_id: targetId }, ownerOf(row));
  }
  for (const row of related("comments")) {
    createIn("comment", String(row.id), { ...without(row, "id"), project_id: targetId }, String(row.created_by));
  }
  // After the comments they may point at; seen like the work item, as before the move.
  for (const row of related("reactions")) {
    createIn("reaction", String(row.id), { ...without(row, "id"), project_id: targetId }, ownerOf(row));
  }
  for (const row of related("votes")) {
    if (members.has(String(row.user_id))) {
      createIn("vote", String(row.id), { ...without(row, "id"), project_id: targetId });
    }
  }
  // Relations come along: a relation hanging off a moved work item moves with it, and one from
  // another work item to a moved one stays in that work item's project. Both are recreated with
  // their ids, as deleting the moved items removes them first.
  const moved = new Set(ids);
  const relations = sql
    .exec(
      `SELECT * FROM work_item_relations WHERE work_item_id IN (${marks}) OR related_id IN (${marks})`,
      ...ids,
      ...ids
    )
    .toArray();
  for (const row of relations) {
    const fromMoved = moved.has(String(row.work_item_id));
    const owner = rowOf(sql, "work_item", String(row.work_item_id));
    creates.push({
      type: "create",
      entity: "work_item_relation",
      entityId: String(row.id),
      fields: { ...without(row, "id"), ...(fromMoved ? { project_id: targetId } : {}) },
      projectId: fromMoved ? targetId : String(row.project_id),
      ownerId: String(owner?.created_by ?? actorId),
    });
  }
  if (JSON.stringify(creates).length > MAX_CHARS) throw new Rejection(400, "transfer_too_large");

  // Children first, so no parent is cleared on a row that is about to go anyway.
  const deletes: TFollowUp[] = items.toReversed().map((item) => ({
    type: "delete",
    entity: "work_item",
    entityId: String(item.id),
    fields: {},
    ownerId: String(item.created_by),
  }));
  return {
    fields: { updated_at: nowSeconds },
    projectId: sourceId,
    ownerId: String(root.created_by),
    resync: [],
    followUps: [...deletes, ...creates],
  };
};

const MAX_PAGES = 100;

/**
 * Moving a doc, with the docs beneath it, to another project (Plane: page move). A client asks
 * for it by updating the doc's project_id and nothing else. As with work items, the docs are
 * deleted in the source project and created again, with the same ids, in the target. Their
 * documents and saved versions are kept by page id, so they come along; so do favourites.
 */
export const preparePageMove = (
  sql: TSqlLike,
  actorId: string,
  op: TOperation,
  root: TRow,
  nowSeconds: number
): TPrepared => {
  if (Object.keys(op.fields).length !== 1) throw new InvalidField("project_id", "a move changes nothing else");
  const sourceId = root.project_id ? String(root.project_id) : null;
  const rawTarget = op.fields.project_id;
  const targetId = rawTarget === null || rawTarget === undefined || rawTarget === "" ? null : String(rawTarget);
  if (targetId === sourceId) throw new Rejection(400, "move_same_project");
  const actor = pageActorAccess(sql, actorId, root);
  if (
    !actor ||
    !canSeeView(
      actor.role,
      actor.guestViewAll,
      root.access === 0,
      root.owned_by === actorId || !!pageShare(root, actorId)
    )
  ) {
    throw new Rejection(404, "page_not_found");
  }
  // The doc's owner or a project/workspace admin moves it, into a place where they may write docs.
  const writes = actor.role >= ROLE.MEMBER;
  if (!writes || (root.owned_by !== actorId && actor.role !== ROLE.ADMIN)) {
    throw new Rejection(403, "owner_or_admin_required");
  }
  if (targetId !== null) {
    const target = rowOf(sql, "project", targetId);
    if (!target || target.archived_at !== null) throw new Rejection(404, "project_not_found");
    const targetRole = projectRole(sql, actorId, targetId);
    if (targetRole === null || targetRole < ROLE.MEMBER) throw new Rejection(403, "member_required");
  } else {
    const ws = workspaceRole(sql, actorId);
    if (ws === null || ws < ROLE.MEMBER) throw new Rejection(403, "member_required");
  }
  if (root.is_locked === 1) throw new Rejection(400, "page_locked");
  if (root.archived_at !== null) throw new Rejection(400, "page_archived");

  // The doc and the docs beneath it, parents before children.
  const pages = [root];
  for (const page of pages) {
    pages.push(
      ...sql
        .exec(
          sourceId
            ? "SELECT * FROM pages WHERE project_id = ? AND parent_id = ? ORDER BY created_at, id"
            : "SELECT * FROM pages WHERE project_id IS NULL AND parent_id = ? ORDER BY created_at, id",
          ...(sourceId ? [sourceId, page.id] : [page.id])
        )
        .toArray()
    );
    if (pages.length > MAX_PAGES) throw new Rejection(400, "move_too_many");
  }
  // A doc whose owner is not in the target project would be lost to them.
  if (targetId !== null && pages.some((page) => projectRole(sql, String(page.owned_by), targetId) === null)) {
    throw new Rejection(400, "owner_not_in_target");
  }
  const ids = pages.map((page) => String(page.id));
  const favourites = sql
    .exec(
      `SELECT * FROM favorites WHERE entity_type = 'page' AND entity_identifier IN (${ids.map(() => "?").join(", ")})`,
      ...ids
    )
    .toArray();

  const filterShares = (raw: unknown) => {
    try {
      const parsed = JSON.parse(String(raw ?? "{}")) as Record<string, unknown>;
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(parsed).filter(([uid]) =>
            targetId !== null ? projectRole(sql, uid, targetId) !== null : workspaceRole(sql, uid) !== null
          )
        )
      );
    } catch {
      return "{}";
    }
  };

  // Children first, so no parent is cleared on a row that is about to go anyway.
  const deletes: TFollowUp[] = pages.toReversed().map((page) => ({
    type: "delete",
    entity: "page",
    entityId: String(page.id),
    fields: {},
    projectId: sourceId,
    ownerId: String(page.owned_by),
  }));
  const creates: TFollowUp[] = pages.map((page) => ({
    type: "create",
    entity: "page",
    entityId: String(page.id),
    fields: {
      ...without(page, "id"),
      project_id: targetId,
      parent_id: page === root ? null : page.parent_id,
      shared_with: filterShares(page.shared_with),
      // A wiki address already used in the target is dropped rather than duplicated.
      slug:
        page.slug !== null &&
        one(
          sql,
          targetId
            ? "SELECT 1 FROM pages WHERE project_id = ? AND slug = ?"
            : "SELECT 1 FROM pages WHERE project_id IS NULL AND slug = ?",
          ...(targetId ? [targetId, page.slug] : [page.slug])
        )
          ? null
          : page.slug,
      updated_at: nowSeconds,
    },
    projectId: targetId,
    ownerId: String(page.owned_by),
  }));
  // Favourites are their owner's alone, wherever they are logged.
  for (const row of favourites) {
    creates.push({
      type: "create",
      entity: "favorite",
      entityId: String(row.id),
      fields: { ...without(row, "id"), project_id: targetId },
      projectId: targetId,
      ownerId: String(row.user_id),
    });
  }
  return {
    fields: { updated_at: nowSeconds },
    projectId: sourceId,
    ownerId: String(root.owned_by),
    resync: [],
    followUps: [...deletes, ...creates],
  };
};
