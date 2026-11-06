// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// The workspace data model behind the sync engine:
// - prepare*(): validate a client operation and check permissions (server only)
// - applyCommitted() (from @plane/edge-sync): writes a committed operation with deterministic
//   cascades; the browser copy runs the same code.
// Fields in committed operations use the storage form: snake_case columns, flags as 0/1 and id lists
// as JSON text.

import {
  canManageCosts,
  canSeeCosts,
  canAddPlanningItem,
  canEditPlanningItem,
  canSeePlanningTools,
  canEditTimeEntry,
  canLogTime,
  canSeeTimeEntry,
  canCreateView,
  canEditView,
  canSeeView,
  canDeletePlanning,
  canManagePlanning,
  canAddProjectMember,
  canChangeProjectRole,
  canComment,
  canCreateProject,
  canCreateWorkItem,
  canDeleteWorkItem,
  canEditComment,
  canEditProject,
  canManageLabels,
  canManageStates,
  canRemoveProjectMember,
  canSeeProject,
  canSeeProjectContent,
  canSeeWorkItem,
  canUpdateWorkItem,
  isRole,
  ROLE,
  type TDenied,
  type TRole,
} from "../permissions";
import { applyCommitted, BOARD_TEMPLATES, TABLE, type TBoardField, type TSqlLike } from "@plane/edge-sync";
import { boardFields, cardProperties, checkFieldsKept } from "./boards";
import type { TEntity, TOperation, TRow } from "./types";

export { applyCommitted, TABLE, type TSqlLike };
export type { TRow };
import {
  color,
  currency,
  date,
  decimal,
  finite,
  flag,
  html,
  id,
  identifier,
  idList,
  integer,
  InvalidField,
  jsonObject,
  nullable,
  oneOf,
  text,
  type TParser,
} from "./validate";

export class Rejection extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = code
  ) {
    super(message);
  }
}

const reject = (denied: TDenied | null) => {
  if (denied) throw new Rejection(denied.status, denied.code);
};

const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
const STATE_GROUPS = ["backlog", "unstarted", "started", "completed", "cancelled"] as const;
const MODULE_STATUSES = ["backlog", "planned", "in-progress", "paused", "completed", "cancelled"] as const;
const GOAL_STATUSES = ["planned", "active", "achieved", "archived"] as const;
const IDEA_STATUSES = ["inbox", "exploring", "accepted", "archived"] as const;
const MAX_KEY_RESULTS = 20;
/** Entities only project admins and members use (see canSeePlanningTools). */
const PLANNING_TOOLS = new Set<TEntity>(["goal", "goal_metric", "idea", "board", "board_card"]);
/** Entities only project admins see (see canSeeCosts). */
const COSTS = new Set<TEntity>(["budget", "cost_rate", "expense"]);
/** Key-result values: Django's DecimalField(18, 4) limited to plus or minus a trillion. */
const metricValue = decimal(4, 1e12);

/** Client-writable fields per entity. `createOnly` fields cannot change afterwards. */
type TFieldSpec = { parse: TParser; required?: boolean; createOnly?: boolean };
const FIELDS: Record<TEntity, Record<string, TFieldSpec>> = {
  project: {
    name: { parse: text(1, 255), required: true },
    identifier: { parse: identifier, required: true },
    description: { parse: text(0, 10_000) },
    network: { parse: oneOf(0, 2) },
    guest_view_all_features: { parse: flag },
    cycle_view: { parse: flag },
    module_view: { parse: flag },
    issue_views_view: { parse: flag },
  },
  project_member: {
    project_id: { parse: id, required: true, createOnly: true },
    user_id: { parse: id, required: true, createOnly: true },
    role: { parse: oneOf(ROLE.ADMIN, ROLE.MEMBER, ROLE.GUEST), required: true },
  },
  state: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    color: { parse: color, required: true },
    state_group: { parse: oneOf(...STATE_GROUPS), required: true },
    sort_order: { parse: finite },
    is_default: { parse: flag },
  },
  label: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    color: { parse: color, required: true },
    sort_order: { parse: finite },
  },
  work_item: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    description_html: { parse: html(100_000) },
    state_id: { parse: id },
    priority: { parse: oneOf(...PRIORITIES) },
    assignee_ids: { parse: idList(20) },
    label_ids: { parse: idList(50) },
    parent_id: { parse: nullable(id) },
    start_date: { parse: nullable(date) },
    target_date: { parse: nullable(date) },
    sort_order: { parse: finite },
    cycle_id: { parse: nullable(id) },
    module_ids: { parse: idList(50) },
  },
  cycle: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    description: { parse: text(0, 10_000) },
    start_date: { parse: nullable(date) },
    end_date: { parse: nullable(date) },
    sort_order: { parse: finite },
    // Any non-null value archives; the server records the time.
    archived_at: { parse: nullable(finite) },
  },
  module: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    description: { parse: text(0, 10_000) },
    status: { parse: oneOf(...MODULE_STATUSES) },
    lead_id: { parse: nullable(id) },
    member_ids: { parse: idList(100) },
    start_date: { parse: nullable(date) },
    target_date: { parse: nullable(date) },
    sort_order: { parse: finite },
    archived_at: { parse: nullable(finite) },
  },
  view: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    description: { parse: text(0, 10_000) },
    access: { parse: oneOf(0, 1) },
    rich_filters: { parse: jsonObject(20_000) },
    display_filters: { parse: jsonObject(20_000) },
    display_properties: { parse: jsonObject(20_000) },
    sort_order: { parse: finite },
  },
  // The server creates notifications; the receiver only marks them read or archived.
  notification: {
    read_at: { parse: nullable(finite) },
    archived_at: { parse: nullable(finite) },
  },
  comment: {
    work_item_id: { parse: id, required: true, createOnly: true },
    body_html: { parse: html(100_000), required: true },
  },
  // Django lets the work item change on update; edge keeps it, so who may see the entry stays
  // the same. Moving time to another item is a delete and a new entry.
  time_entry: {
    work_item_id: { parse: id, required: true, createOnly: true },
    spent_on: { parse: date, required: true },
    duration_minutes: { parse: integer(1, 1440), required: true },
    note: { parse: text(0, 2000) },
  },
  goal: {
    project_id: { parse: id, required: true, createOnly: true },
    title: { parse: text(1, 255), required: true },
    description: { parse: text(0, 10_000) },
    status: { parse: oneOf(...GOAL_STATUSES) },
    target_date: { parse: nullable(date) },
    work_item_ids: { parse: idList(200) },
  },
  goal_metric: {
    goal_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    unit: { parse: text(0, 40) },
    start_value: { parse: metricValue },
    target_value: { parse: metricValue, required: true },
    current_value: { parse: metricValue },
  },
  idea: {
    project_id: { parse: id, required: true, createOnly: true },
    title: { parse: text(1, 255), required: true },
    description: { parse: text(0, 10_000) },
    status: { parse: oneOf(...IDEA_STATUSES) },
    goal_id: { parse: nullable(id) },
    // Set once, when the idea becomes a work item ("convert").
    work_item_id: { parse: id },
  },
  board: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    description: { parse: text(0, 10_000) },
    fields: { parse: boardFields },
    template: { parse: oneOf("custom", ...Object.keys(BOARD_TEMPLATES)), createOnly: true },
    is_archived: { parse: flag },
  },
  board_card: {
    board_id: { parse: id, required: true, createOnly: true },
    title: { parse: text(1, 255), required: true },
    description: { parse: text(0, 10_000) },
    // Checked against the board's fields in prepare().
    properties: { parse: jsonObject(100_000) },
    work_item_id: { parse: nullable(id) },
    is_archived: { parse: flag },
  },
  budget: {
    project_id: { parse: id, required: true, createOnly: true },
    currency: { parse: currency, required: true },
    planned_amount: { parse: decimal(2, 1e12, 0) },
  },
  // cost.py has no edits for rates: a new rate takes effect from its date.
  cost_rate: {
    project_id: { parse: id, required: true, createOnly: true },
    user_id: { parse: id, required: true, createOnly: true },
    hourly_rate: { parse: decimal(4, 1e8, 0), required: true, createOnly: true },
    effective_from: { parse: date, required: true, createOnly: true },
  },
  expense: {
    project_id: { parse: id, required: true, createOnly: true },
    spent_on: { parse: date, required: true },
    amount: { parse: decimal(2, 1e12, 0.01), required: true },
    category: { parse: text(0, 80) },
    description: { parse: text(1, 2000), required: true },
  },
};

// ---------------------------------------------------------------- reads

const one = (sql: TSqlLike, query: string, ...bindings: unknown[]): TRow | undefined =>
  sql.exec(query, ...bindings).toArray()[0];

export const rowOf = (sql: TSqlLike, entity: TEntity, entityId: string) =>
  one(sql, `SELECT * FROM ${TABLE[entity]} WHERE id = ?`, entityId);

export const workspaceRole = (sql: TSqlLike, userId: string): TRole | null => {
  const role = one(sql, "SELECT role FROM members WHERE user_id = ?", userId)?.role;
  return isRole(role) ? role : null;
};

export const projectRole = (sql: TSqlLike, userId: string, projectId: string): TRole | null => {
  const role = one(
    sql,
    "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    userId
  )?.role;
  return isRole(role) ? role : null;
};

const projectAdmins = (sql: TSqlLike, projectId: string) =>
  Number(
    one(sql, "SELECT count(*) AS n FROM project_members WHERE project_id = ? AND role = ?", projectId, ROLE.ADMIN)?.n
  );

const requireRow = (sql: TSqlLike, entity: TEntity, entityId: string) => {
  const row = rowOf(sql, entity, entityId);
  if (!row) throw new Rejection(404, `${entity}_not_found`);
  return row;
};

// ---------------------------------------------------------------- prepare (server)

export type TPrepared = {
  /** Fields to commit, in storage form, including server-assigned ones. */
  fields: TRow;
  projectId: string | null;
  ownerId: string | null;
  /** Users whose visible data changes shape and who must reload a snapshot. */
  resync: string[];
  /** Updates the server makes as a consequence, committed in the same transaction. */
  followUps?: { entity: TEntity; entityId: string; fields: TRow }[];
};

const parseFields = (entity: TEntity, type: "create" | "update", raw: Record<string, unknown>) => {
  const spec = FIELDS[entity];
  const out: TRow = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = spec[key];
    if (!field) throw new InvalidField(key, "is not a writable field");
    if (type === "update" && field.createOnly) throw new InvalidField(key, "cannot be changed");
    out[key] = field.parse(value, key);
  }
  if (type === "create") {
    for (const [key, field] of Object.entries(spec)) {
      if (field.required && !(key in out)) throw new InvalidField(key, "is required");
    }
  } else if (Object.keys(out).length === 0) {
    throw new InvalidField("fields", "nothing to change");
  }
  return out;
};

const nextSortOrder = (sql: TSqlLike, table: string, projectId: string) =>
  Number(one(sql, `SELECT coalesce(max(sort_order), 0) AS m FROM ${table} WHERE project_id = ?`, projectId)?.m) +
  65_535;

/** Checks that referenced rows exist in the same project. */
const checkWorkItemRefs = (sql: TSqlLike, projectId: string, itemId: string, fields: TRow, today: string) => {
  if (
    typeof fields.state_id === "string" &&
    !one(sql, "SELECT 1 FROM states WHERE id = ? AND project_id = ?", fields.state_id, projectId)
  ) {
    throw new InvalidField("state_id", "must be a state of this project");
  }
  for (const labelId of JSON.parse(String(fields.label_ids ?? "[]")) as string[]) {
    if (!one(sql, "SELECT 1 FROM labels WHERE id = ? AND project_id = ?", labelId, projectId)) {
      throw new InvalidField("label_ids", "must be labels of this project");
    }
  }
  for (const userId of JSON.parse(String(fields.assignee_ids ?? "[]")) as string[]) {
    if (projectRole(sql, userId, projectId) === null) throw new InvalidField("assignee_ids", "must be project members");
  }
  if (typeof fields.cycle_id === "string") {
    const cycle = one(sql, "SELECT project_id, end_date, archived_at FROM cycles WHERE id = ?", fields.cycle_id);
    if (!cycle || cycle.project_id !== projectId) throw new InvalidField("cycle_id", "must be a cycle of this project");
    // cycle/issue.py: a completed cycle takes no new work items.
    if (isCompleted(cycle.end_date, today)) throw new Rejection(400, "cycle_completed");
    if (cycle.archived_at !== null) throw new Rejection(400, "cycle_archived");
  }
  for (const moduleId of JSON.parse(String(fields.module_ids ?? "[]")) as string[]) {
    if (!one(sql, "SELECT 1 FROM modules WHERE id = ? AND project_id = ?", moduleId, projectId)) {
      throw new InvalidField("module_ids", "must be modules of this project");
    }
  }
  if (typeof fields.parent_id === "string") {
    if (fields.parent_id === itemId) throw new InvalidField("parent_id", "cannot be the item itself");
    // Walk up from the new parent: reaching this item would create a loop.
    let cursor: unknown = fields.parent_id;
    for (let depth = 0; typeof cursor === "string"; depth++) {
      const parent = one(sql, "SELECT id, project_id, parent_id FROM work_items WHERE id = ?", cursor);
      if (!parent || parent.project_id !== projectId)
        throw new InvalidField("parent_id", "must be a work item of this project");
      if (parent.parent_id === itemId || depth > 100) throw new InvalidField("parent_id", "would create a loop");
      cursor = parent.parent_id;
    }
  }
};

const checkDates = (start: unknown, target: unknown, field = "target_date") => {
  if (typeof start === "string" && typeof target === "string" && start > target) {
    throw new InvalidField(field, "must not be before start_date");
  }
};

const utcDate = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** A cycle is completed once its end date has passed (UTC). */
const isCompleted = (endDate: unknown, today: string) => typeof endDate === "string" && endDate < today;

/** Project members only: leads and module members. */
const checkMembers = (sql: TSqlLike, projectId: string, fields: TRow) => {
  if (typeof fields.lead_id === "string" && projectRole(sql, fields.lead_id, projectId) === null) {
    throw new InvalidField("lead_id", "must be a project member");
  }
  for (const userId of JSON.parse(String(fields.member_ids ?? "[]")) as string[]) {
    if (projectRole(sql, userId, projectId) === null) throw new InvalidField("member_ids", "must be project members");
  }
};

export const prepare = (sql: TSqlLike, actorId: string, op: TOperation, nowSeconds: number): TPrepared => {
  const ws = workspaceRole(sql, actorId);
  if (ws === null) throw new Rejection(403, "not_a_member");
  const existing = op.type === "create" ? undefined : requireRow(sql, op.entity, op.entityId);
  if (op.type === "create" && rowOf(sql, op.entity, op.entityId)) throw new Rejection(409, "already_exists");
  const fields = op.type === "delete" ? {} : parseFields(op.entity, op.type, op.fields);
  const stamp =
    op.type === "create"
      ? { created_by: actorId, created_at: nowSeconds, updated_at: nowSeconds }
      : { updated_at: nowSeconds };
  const resync: string[] = [];

  switch (op.entity) {
    case "project": {
      if (op.type === "create") reject(canCreateProject(ws));
      else reject(canEditProject(ws, projectRole(sql, actorId, op.entityId)));
      if (
        typeof fields.identifier === "string" &&
        one(sql, "SELECT 1 FROM projects WHERE identifier = ? AND id <> ?", fields.identifier, op.entityId)
      ) {
        throw new Rejection(409, "identifier_taken");
      }
      if (op.type === "update" && ("network" in fields || "guest_view_all_features" in fields)) {
        // Who can see what changed: everyone in the workspace reloads.
        for (const row of sql.exec("SELECT user_id FROM members").toArray()) resync.push(String(row.user_id));
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId: op.entityId,
        ownerId: null,
        resync,
      };
    }

    case "project_member": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      const targetId = String(existing?.user_id ?? fields.user_id);
      const targetWs = workspaceRole(sql, targetId);
      if (op.type === "create") {
        reject(canAddProjectMember(pr, targetWs, fields.role as TRole));
        if (projectRole(sql, targetId, projectId) !== null) throw new Rejection(409, "already_a_member");
      } else if (op.type === "update") {
        reject(canChangeProjectRole(actorId, ws, pr, targetId, targetWs, fields.role as TRole));
        if (existing?.role === ROLE.ADMIN && fields.role !== ROLE.ADMIN && projectAdmins(sql, projectId) <= 1) {
          throw new Rejection(400, "last_project_admin");
        }
      } else {
        reject(
          canRemoveProjectMember(
            actorId,
            pr,
            targetId,
            projectRole(sql, targetId, projectId),
            projectAdmins(sql, projectId)
          )
        );
      }
      // The member's visible data appears, changes shape or disappears.
      if (op.type !== "delete") resync.push(targetId);
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }

    case "state": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      reject(canManageStates(projectRole(sql, actorId, projectId)));
      if (op.type === "create" && fields.sort_order === undefined)
        fields.sort_order = nextSortOrder(sql, "states", projectId);
      if (op.type === "update" && fields.is_default === 0 && existing?.is_default === 1) {
        throw new InvalidField("is_default", "choose another default state instead");
      }
      if (op.type === "delete") {
        if (existing?.is_default === 1) throw new Rejection(400, "default_state");
        if (one(sql, "SELECT 1 FROM work_items WHERE state_id = ? LIMIT 1", op.entityId))
          throw new Rejection(400, "state_in_use");
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }

    case "label": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      reject(canManageLabels(projectRole(sql, actorId, projectId)));
      if (op.type === "create" && fields.sort_order === undefined)
        fields.sort_order = nextSortOrder(sql, "labels", projectId);
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }

    case "work_item": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      const project = rowOf(sql, "project", projectId);
      if (!project) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      const ownerId = String(existing?.created_by ?? actorId);
      const isCreator = ownerId === actorId;
      if (op.type === "create") {
        reject(canCreateWorkItem(pr));
        fields.state_id ??= one(sql, "SELECT id FROM states WHERE project_id = ? AND is_default = 1", projectId)?.id;
        if (fields.state_id === undefined) throw new Rejection(400, "project_has_no_default_state");
        fields.priority ??= "none";
        fields.sort_order ??= nextSortOrder(sql, "work_items", projectId);
        fields.sequence_id =
          Number(
            one(sql, "SELECT coalesce(max(sequence_id), 0) AS m FROM work_items WHERE project_id = ?", projectId)?.m
          ) + 1;
      } else {
        // A guest who cannot see an item cannot touch it, whatever the role rules say.
        if (!canSeeWorkItem(pr, project.guest_view_all_features === 1, isCreator))
          throw new Rejection(404, "work_item_not_found");
        reject(op.type === "update" ? canUpdateWorkItem(pr, isCreator) : canDeleteWorkItem(pr, isCreator));
      }
      // cycle/issue.py, module/issue.py: moving work in or out of cycles and modules needs
      // admin or member, even for a guest editing their own item.
      if ("cycle_id" in fields || "module_ids" in fields) reject(canManagePlanning(pr));
      if (op.type !== "delete") {
        checkWorkItemRefs(sql, projectId, op.entityId, fields, utcDate(nowSeconds));
        checkDates(fields.start_date ?? existing?.start_date, fields.target_date ?? existing?.target_date);
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId, resync };
    }

    case "cycle":
    case "module": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      const table = op.entity === "cycle" ? "cycles" : "modules";
      if (op.type === "delete") reject(canDeletePlanning(pr, existing?.created_by === actorId));
      else reject(canManagePlanning(pr));
      if (op.type === "create" && fields.sort_order === undefined)
        fields.sort_order = nextSortOrder(sql, table, projectId);
      if (op.type !== "delete") {
        const merged = { ...existing, ...fields };
        if (op.entity === "cycle") checkDates(merged.start_date, merged.end_date, "end_date");
        else {
          checkDates(merged.start_date, merged.target_date);
          checkMembers(sql, projectId, fields);
        }
        if (fields.archived_at !== undefined && fields.archived_at !== null) {
          // Only finished work is archived: cycle/archive.py, module/archive.py.
          const finished =
            op.entity === "cycle"
              ? isCompleted(merged.end_date, utcDate(nowSeconds))
              : merged.status === "completed" || merged.status === "cancelled";
          if (!finished) throw new Rejection(400, `${op.entity}_not_finished`);
          fields.archived_at = nowSeconds;
        }
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }

    case "view": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      const ownerId = String(existing?.created_by ?? actorId);
      const isCreator = ownerId === actorId;
      if (op.type === "create") reject(canCreateView(pr));
      else {
        const project = rowOf(sql, "project", projectId);
        // A view someone cannot see does not exist for them.
        if (!canSeeView(pr, project?.guest_view_all_features === 1, existing?.access === 1, isCreator))
          throw new Rejection(404, "view_not_found");
        reject(op.type === "update" ? canEditView(isCreator) : canDeletePlanning(pr, isCreator));
      }
      if (op.type === "create" && fields.sort_order === undefined)
        fields.sort_order = nextSortOrder(sql, "views", projectId);
      if (op.type === "update" && "access" in fields && fields.access !== existing?.access) {
        // Public to private or back: the view appears or disappears for others.
        for (const row of sql.exec("SELECT user_id FROM project_members WHERE project_id = ?", projectId).toArray()) {
          if (row.user_id !== actorId) resync.push(String(row.user_id));
        }
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId, resync };
    }

    case "notification": {
      if (op.type === "create") throw new Rejection(403, "server_only");
      // Someone else's notification does not exist for this user.
      if (existing?.receiver_id !== actorId) throw new Rejection(404, "notification_not_found");
      for (const key of ["read_at", "archived_at"] as const) {
        if (fields[key] !== undefined && fields[key] !== null) fields[key] = nowSeconds;
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId: String(existing.project_id),
        ownerId: actorId,
        resync,
      };
    }

    case "time_entry": {
      const workItemId = String(existing?.work_item_id ?? fields.work_item_id);
      const item = rowOf(sql, "work_item", workItemId);
      if (!item) throw new InvalidField("work_item_id", "must be a work item");
      const projectId = String(item.project_id);
      const pr = projectRole(sql, actorId, projectId);
      const ownerId = String(existing?.user_id ?? actorId);
      reject(canLogTime(pr));
      if (op.type === "create") {
        fields.project_id = projectId;
        fields.user_id = actorId;
      } else {
        // An entry someone may not see does not exist for them.
        if (!canSeeTimeEntry(pr, ownerId === actorId)) throw new Rejection(404, "time_entry_not_found");
        reject(canEditTimeEntry(ownerId === actorId));
      }
      // Django checks "not in the future" in the browser's time zone, which the server cannot
      // trust; edge allows up to today in the furthest-ahead zone (UTC+14). The web app also
      // checks the person's own date before sending.
      if (typeof fields.spent_on === "string" && fields.spent_on > utcDate(nowSeconds + 14 * 3600)) {
        throw new InvalidField("spent_on", "cannot be in the future");
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId, resync };
    }

    case "goal":
    case "idea": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      reject(canAddPlanningItem(pr));
      if (op.type !== "create") reject(canEditPlanningItem(pr, existing?.created_by === actorId));
      if (op.type === "delete") return { fields: {}, projectId, ownerId: null, resync };
      const followUps: TPrepared["followUps"] = [];
      if (op.entity === "goal") {
        for (const itemId of JSON.parse(String(fields.work_item_ids ?? "[]")) as string[]) {
          if (!one(sql, "SELECT 1 FROM work_items WHERE id = ? AND project_id = ?", itemId, projectId)) {
            throw new InvalidField("work_item_ids", "must be work items of this project");
          }
        }
      } else {
        if (
          typeof fields.goal_id === "string" &&
          !one(sql, "SELECT 1 FROM goals WHERE id = ? AND project_id = ?", fields.goal_id, projectId)
        ) {
          throw new InvalidField("goal_id", "must be a goal of this project");
        }
        if (fields.work_item_id !== undefined) {
          if (typeof existing?.work_item_id === "string") throw new Rejection(409, "already_converted");
          if (!one(sql, "SELECT 1 FROM work_items WHERE id = ? AND project_id = ?", fields.work_item_id, projectId)) {
            throw new InvalidField("work_item_id", "must be a work item of this project");
          }
        }
        // planning.py: an idea's work item joins the idea's goal, whoever owns the goal.
        const goalId = "goal_id" in fields ? fields.goal_id : existing?.goal_id;
        const itemId = fields.work_item_id ?? existing?.work_item_id;
        const goal = typeof goalId === "string" && typeof itemId === "string" ? rowOf(sql, "goal", goalId) : undefined;
        const items = JSON.parse(String(goal?.work_item_ids ?? "[]")) as string[];
        if (goal && !items.includes(String(itemId))) {
          followUps.push({
            entity: "goal",
            entityId: String(goal.id),
            fields: { work_item_ids: JSON.stringify([...items, itemId]), updated_at: nowSeconds },
          });
        }
      }
      return { fields: { ...fields, ...stamp }, projectId, ownerId: null, resync, followUps };
    }

    case "board":
    case "board_card": {
      const board =
        op.entity === "board"
          ? (existing ?? { project_id: fields.project_id, fields: "[]" })
          : rowOf(sql, "board", String(existing?.board_id ?? fields.board_id));
      if (!board) throw new InvalidField("board_id", "must be a board");
      const projectId = String(board.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      reject(canAddPlanningItem(pr));
      // board.py has no delete: boards and cards are archived instead.
      if (op.type === "delete") throw new Rejection(400, "archive_instead");
      if (op.type === "update") reject(canEditPlanningItem(pr, existing?.created_by === actorId));
      const boardFieldList = JSON.parse(String(board.fields)) as TBoardField[];
      if (op.entity === "board") {
        if (op.type === "update" && typeof fields.fields === "string") {
          checkFieldsKept(boardFieldList, JSON.parse(fields.fields) as TBoardField[]);
        }
        // A new board without fields takes its template's (Task board by default).
        if (op.type === "create") {
          fields.template ??= "kanban";
          fields.fields ??= JSON.stringify(BOARD_TEMPLATES[String(fields.template)]?.fields ?? []);
        }
        return { fields: { ...fields, ...stamp }, projectId, ownerId: null, resync };
      }
      // Cards of an archived board are frozen.
      if (board.is_archived === 1) throw new Rejection(400, "board_archived");
      if (op.type === "create") fields.project_id = projectId;
      if (typeof fields.properties === "string") {
        fields.properties = cardProperties(boardFieldList, JSON.parse(fields.properties));
      }
      if (
        typeof fields.work_item_id === "string" &&
        !one(sql, "SELECT 1 FROM work_items WHERE id = ? AND project_id = ?", fields.work_item_id, projectId)
      ) {
        throw new InvalidField("work_item_id", "must be a work item of this project");
      }
      return { fields: { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }

    case "budget":
    case "cost_rate":
    case "expense": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      reject(canManageCosts(projectRole(sql, actorId, projectId)));
      const hasBudget = one(sql, "SELECT 1 FROM budgets WHERE project_id = ?", projectId) !== undefined;
      if (op.entity === "budget") {
        // One budget per project, set and changed but never removed.
        if (op.type === "delete") throw new Rejection(400, "budget_not_deletable");
        if (op.type === "create" && hasBudget) throw new Rejection(409, "budget_exists");
        // No exchange conversion: the currency is fixed once money is recorded in it.
        if (
          op.type === "update" &&
          fields.currency !== undefined &&
          fields.currency !== existing?.currency &&
          (one(sql, "SELECT 1 FROM cost_rates WHERE project_id = ? LIMIT 1", projectId) ||
            one(sql, "SELECT 1 FROM expenses WHERE project_id = ? LIMIT 1", projectId))
        ) {
          throw new InvalidField("currency", "cannot change while rates or expenses exist");
        }
      } else if (op.type === "create" && !hasBudget) {
        throw new Rejection(400, "budget_required");
      }
      if (op.entity === "cost_rate" && op.type === "create") {
        const userId = String(fields.user_id);
        const theirProjectRole = projectRole(sql, userId, projectId);
        const theirWorkspaceRole = workspaceRole(sql, userId);
        if (
          theirProjectRole === null ||
          theirProjectRole < ROLE.MEMBER ||
          theirWorkspaceRole === null ||
          theirWorkspaceRole < ROLE.MEMBER
        ) {
          throw new InvalidField("user_id", "must be an active member of this project");
        }
        if (
          one(
            sql,
            "SELECT 1 FROM cost_rates WHERE project_id = ? AND user_id = ? AND effective_from = ?",
            projectId,
            userId,
            fields.effective_from
          )
        ) {
          throw new InvalidField("effective_from", "a rate already exists for this member on that date");
        }
      }
      // As for time entries, "not in the future" allows today in the furthest-ahead zone.
      if (typeof fields.spent_on === "string" && fields.spent_on > utcDate(nowSeconds + 14 * 3600)) {
        throw new InvalidField("spent_on", "cannot be in the future");
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }

    case "goal_metric": {
      const goal = rowOf(sql, "goal", String(existing?.goal_id ?? fields.goal_id));
      if (!goal) throw new InvalidField("goal_id", "must be a goal");
      const projectId = String(goal.project_id);
      const pr = projectRole(sql, actorId, projectId);
      reject(canAddPlanningItem(pr));
      // goal_metric.py: key results follow their goal's rule, and an archived goal's are frozen.
      reject(canEditPlanningItem(pr, goal.created_by === actorId));
      if (goal.status === "archived") throw new Rejection(400, "goal_archived");
      if (op.type === "delete") return { fields: {}, projectId, ownerId: null, resync };
      if (op.type === "create") {
        const count = Number(one(sql, "SELECT count(*) AS n FROM goal_metrics WHERE goal_id = ?", goal.id)?.n);
        if (count >= MAX_KEY_RESULTS) throw new Rejection(400, "too_many_key_results");
        fields.project_id = projectId;
        fields.start_value ??= "0.0000";
        fields.current_value ??= "0.0000";
      }
      if ((fields.start_value ?? existing?.start_value) === (fields.target_value ?? existing?.target_value)) {
        throw new InvalidField("target_value", "must differ from the starting value");
      }
      return { fields: { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }

    case "comment": {
      const workItemId = String(existing?.work_item_id ?? fields.work_item_id);
      const item = rowOf(sql, "work_item", workItemId);
      if (!item) throw new Rejection(404, "work_item_not_found");
      const projectId = String(item.project_id);
      const project = rowOf(sql, "project", projectId);
      const pr = projectRole(sql, actorId, projectId);
      const canSeeItem = canSeeWorkItem(pr, project?.guest_view_all_features === 1, item.created_by === actorId);
      if (op.type === "create") {
        reject(canComment(pr, canSeeItem));
        fields.project_id = projectId;
      } else {
        if (!canSeeItem) throw new Rejection(404, "comment_not_found");
        reject(canEditComment(pr, existing?.created_by === actorId));
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId,
        ownerId: String(item.created_by),
        resync,
      };
    }
  }
};

/** Rows the server adds when a project is created: the creator as admin and the default states. */
export const projectCreationRows = (projectId: string, actorId: string, nowSeconds: number) => {
  const stamp = { created_by: actorId, created_at: nowSeconds, updated_at: nowSeconds };
  const states = [
    ["Backlog", "#a3a3a3", "backlog", 1],
    ["Todo", "#3f76ff", "unstarted", 0],
    ["In Progress", "#f59e0b", "started", 0],
    ["Done", "#16a34a", "completed", 0],
    ["Cancelled", "#ef4444", "cancelled", 0],
  ] as const;
  return [
    {
      entity: "project_member" as const,
      fields: { project_id: projectId, user_id: actorId, role: ROLE.ADMIN, ...stamp },
    },
    ...states.map(([name, colour, group, isDefault], index) => ({
      entity: "state" as const,
      fields: {
        project_id: projectId,
        name,
        color: colour,
        state_group: group,
        sort_order: (index + 1) * 65_535,
        is_default: isDefault,
        ...stamp,
      },
    })),
  ];
};

// ---------------------------------------------------------------- visibility (server)

/** Workspace members who may see this committed operation, given the current rows. */
export const audienceOf = (
  sql: TSqlLike,
  entity: TEntity,
  projectId: string | null,
  ownerId: string | null,
  entityId?: string
): Set<string> => {
  const users = new Set<string>();
  if (!projectId) return users;
  const project = rowOf(sql, "project", projectId);
  if (!project) return users;
  const network = Number(project.network);
  const guestViewAll = project.guest_view_all_features === 1;
  if (entity === "project") {
    for (const row of sql.exec("SELECT user_id, role FROM members").toArray()) {
      const userId = String(row.user_id);
      if (canSeeProject(row.role as TRole, projectRole(sql, userId, projectId), network)) users.add(userId);
    }
    return users;
  }
  // Only the receiver hears about their notifications.
  if (entity === "notification") return ownerId ? new Set([ownerId]) : users;
  // A deleted view's row is gone: the "before" audience (taken while it existed) covers it.
  const view = entity === "view" && entityId ? rowOf(sql, "view", entityId) : undefined;
  for (const row of sql.exec("SELECT user_id, role FROM project_members WHERE project_id = ?", projectId).toArray()) {
    const userId = String(row.user_id);
    const pr = row.role as TRole;
    const visible =
      entity === "work_item" || entity === "comment"
        ? canSeeWorkItem(pr, guestViewAll, ownerId === userId)
        : entity === "view"
          ? canSeeView(pr, guestViewAll, view?.access === 1, ownerId === userId)
          : entity === "time_entry"
            ? canSeeTimeEntry(pr, ownerId === userId)
            : PLANNING_TOOLS.has(entity)
              ? canSeePlanningTools(pr)
              : COSTS.has(entity)
                ? canSeeCosts(pr)
                : canSeeProjectContent(pr);
    if (visible) users.add(userId);
  }
  return users;
};

/** Every row the user may see, for a full snapshot. */
export const snapshotFor = (sql: TSqlLike, userId: string) => {
  const ws = workspaceRole(sql, userId);
  const out: Record<TEntity, TRow[]> = {
    project: [],
    project_member: [],
    state: [],
    label: [],
    work_item: [],
    comment: [],
    cycle: [],
    module: [],
    view: [],
    notification: [],
    time_entry: [],
    goal: [],
    goal_metric: [],
    idea: [],
    board: [],
    board_card: [],
    budget: [],
    cost_rate: [],
    expense: [],
  };
  if (ws === null) return out;
  for (const project of sql.exec("SELECT * FROM projects ORDER BY created_at").toArray()) {
    const projectId = String(project.id);
    const pr = projectRole(sql, userId, projectId);
    if (!canSeeProject(ws, pr, Number(project.network))) continue;
    out.project.push(project);
    if (!canSeeProjectContent(pr)) continue;
    out.project_member.push(...sql.exec("SELECT * FROM project_members WHERE project_id = ?", projectId).toArray());
    out.state.push(...sql.exec("SELECT * FROM states WHERE project_id = ?", projectId).toArray());
    out.label.push(...sql.exec("SELECT * FROM labels WHERE project_id = ?", projectId).toArray());
    out.cycle.push(...sql.exec("SELECT * FROM cycles WHERE project_id = ?", projectId).toArray());
    out.module.push(...sql.exec("SELECT * FROM modules WHERE project_id = ?", projectId).toArray());
    out.notification.push(
      ...sql.exec("SELECT * FROM notifications WHERE project_id = ? AND receiver_id = ?", projectId, userId).toArray()
    );
    out.view.push(
      ...sql
        .exec("SELECT * FROM views WHERE project_id = ?", projectId)
        .toArray()
        .filter((view) =>
          canSeeView(pr, project.guest_view_all_features === 1, view.access === 1, view.created_by === userId)
        )
    );
    const guestViewAll = project.guest_view_all_features === 1;
    const items = sql
      .exec("SELECT * FROM work_items WHERE project_id = ?", projectId)
      .toArray()
      .filter((item) => canSeeWorkItem(pr, guestViewAll, item.created_by === userId));
    out.work_item.push(...items);
    out.time_entry.push(
      ...sql
        .exec("SELECT * FROM time_entries WHERE project_id = ?", projectId)
        .toArray()
        .filter((entry) => canSeeTimeEntry(pr, entry.user_id === userId))
    );
    if (canSeePlanningTools(pr)) {
      out.goal.push(...sql.exec("SELECT * FROM goals WHERE project_id = ?", projectId).toArray());
      out.goal_metric.push(...sql.exec("SELECT * FROM goal_metrics WHERE project_id = ?", projectId).toArray());
      out.idea.push(...sql.exec("SELECT * FROM ideas WHERE project_id = ?", projectId).toArray());
      out.board.push(...sql.exec("SELECT * FROM boards WHERE project_id = ?", projectId).toArray());
      out.board_card.push(...sql.exec("SELECT * FROM board_cards WHERE project_id = ?", projectId).toArray());
    }
    if (canSeeCosts(pr)) {
      out.budget.push(...sql.exec("SELECT * FROM budgets WHERE project_id = ?", projectId).toArray());
      out.cost_rate.push(...sql.exec("SELECT * FROM cost_rates WHERE project_id = ?", projectId).toArray());
      out.expense.push(...sql.exec("SELECT * FROM expenses WHERE project_id = ?", projectId).toArray());
    }
    const visibleItems = new Set(items.map((item) => item.id));
    out.comment.push(
      ...sql
        .exec("SELECT * FROM comments WHERE project_id = ?", projectId)
        .toArray()
        .filter((comment) => visibleItems.has(comment.work_item_id))
    );
  }
  return out;
};

/** Whether an old logged operation may be replayed to the user during catch-up. */
export const mayReplay = (
  sql: TSqlLike,
  userId: string,
  entity: TEntity,
  projectId: string | null,
  ownerId: string | null,
  entityId?: string
) => {
  if (!projectId) return false;
  if (entity === "notification") return ownerId === userId;
  const pr = projectRole(sql, userId, projectId);
  const project = rowOf(sql, "project", projectId);
  if (entity === "project") {
    // A deleted project's final delete must still reach former viewers; they drop it locally.
    return project ? canSeeProject(workspaceRole(sql, userId), pr, Number(project.network)) : true;
  }
  if (!project || pr === null) return false;
  if (entity === "work_item" || entity === "comment")
    return canSeeWorkItem(pr, project.guest_view_all_features === 1, ownerId === userId);
  if (entity === "time_entry") return canSeeTimeEntry(pr, ownerId === userId);
  if (PLANNING_TOOLS.has(entity)) return canSeePlanningTools(pr);
  if (COSTS.has(entity)) return canSeeCosts(pr);
  if (entity === "view") {
    const view = entityId ? rowOf(sql, "view", entityId) : undefined;
    // Gone since: replaying its operations reveals nothing and lets the copy drop it.
    if (!view) return true;
    return canSeeView(pr, project.guest_view_all_features === 1, view.access === 1, ownerId === userId);
  }
  return true;
};
