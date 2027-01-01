// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The workspace data model behind the sync engine:
// - prepare(): validate a client operation and check permissions (server only). The rules for
//   the planning features (goals, boards, costs, agile) are in features.ts.
// - applyCommitted() (from @incursion/edge-sync): writes a committed operation with deterministic
//   cascades; the browser copy runs the same code.
// Fields in committed operations use the storage form: snake_case columns, flags as 0/1 and id lists
// as JSON text.

import {
  canCreateView,
  canEditView,
  canSeeView,
  canDeletePlanning,
  canManagePlanning,
  canAddProjectMember,
  canJoinProject,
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
  ROLE,
  type TRole,
} from "../permissions";
import { applyCommitted, ENTITIES, parseSlaHours, slaHoursFor, TABLE, type TSqlLike } from "@incursion/edge-sync";
import { checkProjectRole } from "./agile";
import { checkProRules } from "./pro-rules";
import { canSeeFeature, FEATURE_FIELDS, FEATURES, isFeature, prepareFeature } from "./features";
import {
  canSeePage,
  lastItemNumber,
  one,
  projectRole,
  reject,
  Rejection,
  rowOf,
  utcDate,
  workspaceRole,
  type TFieldSpec,
  type TPrepared,
  pageShare,
} from "./rows";
import type { TEntity, TOperation, TOpType, TRow } from "./types";

export { applyCommitted, type TSqlLike };
export { projectRole, Rejection, rowOf, type TPrepared };
export type { TRow };
import {
  color,
  date,
  finite,
  flag,
  html,
  id,
  identifier,
  idList,
  InvalidField,
  jsonArray,
  linkList,
  jsonObject,
  nullable,
  integer,
  oneOf,
  text,
  webUrl,
  nonNegative,
  shareMap,
  slug,
  type TParser,
} from "./validate";
import { isImageFile, MAX_UPLOAD_BYTES, workspacePrefix } from "../../r2";
import { preparePageMove, prepareTransfer } from "./transfer";

const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
const STATE_GROUPS = ["backlog", "unstarted", "started", "completed", "cancelled"] as const;
const MODULE_STATUSES = ["backlog", "planned", "in-progress", "paused", "completed", "cancelled"] as const;
/** Rows anyone who sees their work item sees, and nobody else: owner is the work item's creator. */
const HANGS_OFF_WORK_ITEM = new Set<TEntity>([
  "comment",
  "reaction",
  "work_item_relation",
  "work_item_activity",
  "work_item_link",
  "work_item_attachment",
  "intake_item",
  "checklist_item",
]);
const ESTIMATE_TYPES = ["points", "categories", "time"] as const;
/** Stored relation types; "blocking" is blocked_by read from the other side. */
const RELATION_TYPES = ["blocked_by", "duplicate", "relates_to"] as const;
/** projects.sla_hours: only known priorities with 1 to 8760 hours, stored as JSON text. */
const slaHours: TParser = (value, field) => {
  const json = String(jsonObject(500)(value, field));
  const rules = parseSlaHours(json);
  if (Object.keys(rules).length !== Object.keys(JSON.parse(json) as object).length) {
    throw new InvalidField(field, "give urgent, high, medium or low 1 to 8760 hours");
  }
  return JSON.stringify(rules);
};
/** Whether a work item with this priority gets an SLA clock in this project. */
const startsSla = (project: TRow, priority: unknown) =>
  slaHoursFor(parseSlaHours(project.sla_hours), priority) !== null;
/** Client-writable fields per entity. `createOnly` fields cannot change afterwards. */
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
    agile_view: { parse: flag },
    planning_view: { parse: flag },
    boards_view: { parse: flag },
    costs_view: { parse: flag },
    estimate: { parse: nullable(id) },
    inbox_view: { parse: flag },
    page_view: { parse: flag },
    archived_at: { parse: nullable(finite) },
    wiki_links: { parse: linkList },
    due_soon_days: { parse: integer(0, 365) },
    sla_hours: { parse: slaHours },
    project_lead: { parse: nullable(id) },
    default_assignee: { parse: nullable(id) },
    logo_props: { parse: jsonObject(2_000) },
    archive_in: { parse: integer(0, 12) },
    close_in: { parse: integer(0, 12) },
    close_state: { parse: nullable(id) },
  },
  project_member: {
    project_id: { parse: id, required: true, createOnly: true },
    user_id: { parse: id, required: true, createOnly: true },
    role: { parse: oneOf(ROLE.ADMIN, ROLE.MEMBER, ROLE.GUEST), required: true },
    watch_level: { parse: oneOf("involved", "all", "none") },
  },
  state: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    color: { parse: color, required: true },
    state_group: { parse: oneOf(...STATE_GROUPS), required: true },
    description: { parse: text(0, 1_000) },
    sort_order: { parse: finite },
    is_default: { parse: flag },
    workflow: { parse: text(1, 60) },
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
    archived_at: { parse: nullable(finite) },
    estimate_point: { parse: nullable(id) },
    section_id: { parse: nullable(id) },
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
    // Points the team can take on in this sprint.
    availability: { parse: nullable(nonNegative(100_000)) },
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
    links: { parse: linkList },
  },
  section: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    sort_order: { parse: finite },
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
    logo_props: { parse: jsonObject(2_000) },
  },
  // The server creates notifications; the receiver only marks them read or archived.
  notification: {
    read_at: { parse: nullable(finite) },
    archived_at: { parse: nullable(finite) },
    snoozed_till: { parse: nullable(finite) },
  },
  comment: {
    work_item_id: { parse: id, required: true, createOnly: true },
    body_html: { parse: html(100_000), required: true },
    parent_id: { parse: nullable(id), createOnly: true },
  },
  work_item_relation: {
    work_item_id: { parse: id, required: true, createOnly: true },
    related_id: { parse: id, required: true, createOnly: true },
    relation_type: { parse: oneOf(...RELATION_TYPES), required: true, createOnly: true },
  },
  work_item_link: {
    work_item_id: { parse: id, required: true, createOnly: true },
    title: { parse: text(0, 255) },
    url: { parse: webUrl, required: true },
  },
  checklist_item: {
    work_item_id: { parse: id, required: true, createOnly: true },
    text: { parse: text(1, 500), required: true },
    done: { parse: flag },
    sort_order: { parse: finite },
  },
  work_item_attachment: {
    work_item_id: { parse: id, required: true, createOnly: true },
    file_key: { parse: text(1, 1024), required: true, createOnly: true },
    name: { parse: text(1, 255), required: true, createOnly: true },
    size: { parse: integer(1, MAX_UPLOAD_BYTES), required: true, createOnly: true },
    content_type: { parse: text(1, 255), required: true, createOnly: true },
  },
  estimate: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    description: { parse: text(0, 2000) },
    type: { parse: oneOf(...ESTIMATE_TYPES), required: true, createOnly: true },
    last_used: { parse: flag },
  },
  estimate_point: {
    estimate_id: { parse: id, required: true, createOnly: true },
    key: { parse: integer(0, 1000), required: true },
    value: { parse: text(1, 20), required: true },
    description: { parse: text(0, 500) },
  },
  // description_html is written by the server when the document is saved, not by clients.
  page: {
    project_id: { parse: nullable(id), createOnly: true },
    name: { parse: text(0, 255) },
    access: { parse: oneOf(0, 1) },
    color: { parse: text(0, 32) },
    logo_props: { parse: jsonObject(2_000) },
    is_locked: { parse: flag },
    archived_at: { parse: nullable(finite) },
    parent_id: { parse: nullable(id) },
    sort_order: { parse: finite },
    shared_with: { parse: shareMap },
    slug: { parse: nullable(slug) },
  },
  intake_item: {
    work_item_id: { parse: id, required: true, createOnly: true },
    status: { parse: oneOf(-2, -1, 0, 1, 2) },
    snoozed_till: { parse: nullable(finite) },
    duplicate_to: { parse: nullable(id) },
    source: { parse: oneOf("IN_APP", "FORMS", "EMAIL"), createOnly: true },
  },
  // user_id is set by the server: a favourite always belongs to whoever made it.
  favorite: {
    entity_type: {
      parse: oneOf("project", "cycle", "module", "view", "page", "issue", "folder"),
      required: true,
      createOnly: true,
    },
    entity_identifier: { parse: nullable(id), createOnly: true },
    project_id: { parse: nullable(id), createOnly: true },
    name: { parse: text(0, 255) },
    parent_id: { parse: nullable(id) },
    sequence: { parse: finite },
  },
  work_item_subscription: {
    work_item_id: { parse: id, required: true, createOnly: true },
    subscribed: { parse: flag, required: true },
  },
  reaction: {
    work_item_id: { parse: id, required: true, createOnly: true },
    comment_id: { parse: nullable(id), createOnly: true },
    reaction: { parse: text(1, 32), required: true, createOnly: true },
  },
  automation_rule: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    enabled: { parse: flag },
    trigger: { parse: jsonObject(10_000) },
    conditions: { parse: jsonArray(20_000) },
    actions: { parse: jsonArray(20_000) },
  },
  recurring_work_item: {
    project_id: { parse: id, required: true, createOnly: true },
    name: { parse: text(1, 255), required: true },
    description_html: { parse: html(50_000) },
    priority: { parse: oneOf(...PRIORITIES) },
    state_id: { parse: nullable(id) },
    assignee_ids: { parse: idList(20) },
    label_ids: { parse: idList(50) },
    frequency: { parse: oneOf("daily", "weekly", "monthly"), required: true },
    interval: { parse: integer(1, 52) },
    day_of_week: { parse: nullable(integer(0, 6)) },
    day_of_month: { parse: nullable(integer(1, 31)) },
    next_run_at: { parse: finite, required: true },
    last_run_at: { parse: nullable(finite) },
    enabled: { parse: flag },
  },
  // Written by the server only (activity.ts); clients cannot write it.
  work_item_activity: {},
  // Time tracking was removed. The entity stays in the frozen sync format and its stored rows are
  // kept, but no change to it is accepted, synced or replayed.
  time_entry: {},
  ...FEATURE_FIELDS,
};

// Reads

const projectAdmins = (sql: TSqlLike, projectId: string) =>
  Number(
    one(sql, "SELECT count(*) AS n FROM project_members WHERE project_id = ? AND role = ?", projectId, ROLE.ADMIN)?.n
  );

const requireRow = (sql: TSqlLike, entity: TEntity, entityId: string) => {
  const row = rowOf(sql, entity, entityId);
  if (!row) throw new Rejection(404, `${entity}_not_found`);
  return row;
};

// Prepare (server)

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

export const nextSortOrder = (sql: TSqlLike, table: string, projectId: string) =>
  Number(one(sql, `SELECT coalesce(max(sort_order), 0) AS m FROM ${table} WHERE project_id = ?`, projectId)?.m) +
  65_535;

/** Checks that referenced rows exist in the same project. */
/** Refuses a parent that is the row itself or sits below it: both would drop out of the tree. */
const refuseLoop = (sql: TSqlLike, table: "pages" | "favorites", rowId: string, parentId: string) => {
  const loop = one(
    sql,
    `WITH RECURSIVE up(id) AS (
       VALUES (?) UNION SELECT t.parent_id FROM ${table} t JOIN up ON t.id = up.id WHERE t.parent_id IS NOT NULL
     ) SELECT 1 FROM up WHERE id = ?`,
    parentId,
    rowId
  );
  if (loop) throw new InvalidField("parent_id", "would create a loop");
};

const checkWorkItemRefs = (
  sql: TSqlLike,
  projectId: string,
  itemId: string,
  fields: TRow,
  today: string,
  existing?: TRow
) => {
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
  if (
    typeof fields.estimate_point === "string" &&
    !one(sql, "SELECT 1 FROM estimate_points WHERE id = ? AND project_id = ?", fields.estimate_point, projectId)
  ) {
    throw new InvalidField("estimate_point", "must be an estimate point of this project");
  }
  if (typeof fields.cycle_id === "string") {
    const cycle = one(sql, "SELECT project_id, end_date, archived_at FROM cycles WHERE id = ?", fields.cycle_id);
    if (!cycle || cycle.project_id !== projectId) throw new InvalidField("cycle_id", "must be a cycle of this project");
    // A completed cycle takes no new work items.
    const changingCycle = existing === undefined || fields.cycle_id !== existing.cycle_id;
    if (changingCycle && isCompleted(cycle.end_date, today)) throw new Rejection(400, "cycle_completed");
    if (changingCycle && cycle.archived_at !== null) throw new Rejection(400, "cycle_archived");
  }
  for (const moduleId of JSON.parse(String(fields.module_ids ?? "[]")) as string[]) {
    if (!one(sql, "SELECT 1 FROM modules WHERE id = ? AND project_id = ?", moduleId, projectId)) {
      throw new InvalidField("module_ids", "must be modules of this project");
    }
  }
  if (
    typeof fields.section_id === "string" &&
    !one(sql, "SELECT 1 FROM sections WHERE id = ? AND project_id = ?", fields.section_id, projectId)
  ) {
    throw new InvalidField("section_id", "must be a section of this project");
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

/** Whether an automation rule's actions hand work to the AI agent. */
const asksAgent = (actions: unknown): boolean => {
  try {
    const list: unknown = JSON.parse(String(actions));
    return (
      Array.isArray(list) &&
      list.some(
        (action: { action?: unknown; type?: unknown } | null) => (action?.action ?? action?.type) === "ask_agent"
      )
    );
  } catch {
    return false;
  }
};

/**
 * Checks an operation and returns what to commit: first the entity's own rules, then the actor's
 * custom project role, if they have one (agile.ts).
 */
export const prepare = (sql: TSqlLike, actorId: string, op: TOperation, nowSeconds: number): TPrepared => {
  const prepared = prepareEntity(sql, actorId, op, nowSeconds);
  if (prepared.projectId) checkProjectRole(sql, actorId, prepared.projectId, op);
  checkProRules(sql, actorId, prepared.projectId ?? null, op);
  return prepared;
};

/**
 * Someone else changed this description after the version the person was editing (they were offline):
 * keep that text and put this one below it, so neither is lost.
 */
const withOtherDescription = (sql: TSqlLike, actorId: string, op: TOperation, mine: string): string => {
  if (op.baseSeq === undefined) return mine;
  const row = one(
    sql,
    `SELECT json_extract(fields, '$.description_html') AS html FROM oplog
     WHERE seq > ? AND entity = 'work_item' AND entity_id = ? AND actor_id <> ?
       AND json_extract(fields, '$.description_html') IS NOT NULL
     ORDER BY seq DESC LIMIT 1`,
    op.baseSeq,
    op.entityId,
    actorId
  );
  const theirs = String(row?.html ?? "");
  if (theirs.replace(/<[^>]*>/g, "").trim() === "" || theirs === mine) return mine;
  const both = `${theirs}<p><strong>Another version, written at the same time:</strong></p>${mine}`;
  return both.length > 100_000 ? mine : both;
};

const prepareEntity = (sql: TSqlLike, actorId: string, op: TOperation, nowSeconds: number): TPrepared => {
  const ws = workspaceRole(sql, actorId);
  if (ws === null) throw new Rejection(403, "not_a_member");
  if (op.entity === "time_entry") throw new Rejection(400, "time_tracking_removed");
  if (op.entity === "work_item_activity") throw new Rejection(403, "server_only");
  const existing = op.type === "create" ? undefined : requireRow(sql, op.entity, op.entityId);
  if (op.type === "create" && rowOf(sql, op.entity, op.entityId)) throw new Rejection(409, "already_exists");
  // Changing a work item's project is a transfer, with rules of its own.
  if (op.entity === "work_item" && op.type === "update" && "project_id" in op.fields) {
    return prepareTransfer(sql, actorId, op, existing!, nowSeconds);
  }
  // Changing a doc's project moves it, with the docs beneath it.
  if (op.entity === "page" && op.type === "update" && "project_id" in op.fields) {
    return preparePageMove(sql, actorId, op, existing!, nowSeconds);
  }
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
      // Archiving: the server sets the time.
      if (op.type === "update" && fields.archived_at !== undefined && fields.archived_at !== null)
        fields.archived_at = nowSeconds;
      if (
        typeof fields.identifier === "string" &&
        one(sql, "SELECT 1 FROM projects WHERE identifier = ? AND id <> ?", fields.identifier, op.entityId)
      ) {
        throw new Rejection(409, "identifier_taken");
      }
      if (
        typeof fields.estimate === "string" &&
        !one(sql, "SELECT 1 FROM estimates WHERE id = ? AND project_id = ?", fields.estimate, op.entityId)
      ) {
        throw new InvalidField("estimate", "must be an estimate of this project");
      }
      if (op.type === "update" && ("network" in fields || "guest_view_all_features" in fields)) {
        // Who can see what changed: everyone in the workspace reloads.
        for (const row of sql.exec("SELECT user_id FROM members").toArray()) resync.push(String(row.user_id));
      }
      const followUps: NonNullable<TPrepared["followUps"]> = [];
      for (const field of ["project_lead", "default_assignee"] as const) {
        const userId = fields[field];
        if (typeof userId !== "string" || projectRole(sql, userId, op.entityId) !== null) continue;
        // The creator becomes a member with the project; a lead picked while creating it joins too.
        if (op.type === "create" && userId === actorId) continue;
        const wsRole = workspaceRole(sql, userId);
        if (op.type !== "create" || field !== "project_lead" || wsRole === null || wsRole < ROLE.MEMBER) {
          throw new InvalidField(field, "must be a project member");
        }
        followUps.push({
          type: "create",
          entity: "project_member",
          entityId: crypto.randomUUID(),
          fields: { project_id: op.entityId, user_id: userId, role: ROLE.ADMIN, ...stamp },
        });
        resync.push(userId);
      }
      if (
        typeof fields.close_state === "string" &&
        !one(
          sql,
          "SELECT 1 FROM states WHERE id = ? AND project_id = ? AND state_group IN ('completed', 'cancelled')",
          fields.close_state,
          op.entityId
        )
      ) {
        throw new InvalidField("close_state", "must be a completed or cancelled state of this project");
      }
      if (
        fields.inbox_view === 1 &&
        !one(sql, "SELECT 1 FROM states WHERE project_id = ? AND is_triage = 1", op.entityId)
      ) {
        followUps.push({
          type: "create",
          entity: "state",
          entityId: crypto.randomUUID(),
          fields: {
            project_id: op.entityId,
            name: "Triage",
            color: "#4e5355",
            state_group: "backlog",
            is_triage: 1,
            sort_order: 65535,
            is_default: 0,
            created_by: actorId,
            created_at: nowSeconds,
            updated_at: nowSeconds,
          },
        });
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId: op.entityId,
        ownerId: null,
        resync,
        ...(followUps.length > 0 ? { followUps } : {}),
      };
    }

    case "project_member": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      const targetId = String(existing?.user_id ?? fields.user_id);
      const targetWs = workspaceRole(sql, targetId);
      if (op.type === "create") {
        // Adding yourself is joining (only a public project, only as a member); adding anyone
        // else needs a project admin. The permission check comes first, so a refused request
        // never learns whether someone is already in the project.
        // Your own membership is yours to know about.
        if (targetId === actorId && pr !== null) throw new Rejection(409, "already_a_member");
        if (targetId === actorId) {
          const network = Number(one(sql, "SELECT network FROM projects WHERE id = ?", projectId)?.network);
          reject(canJoinProject(targetWs, network, fields.role));
        } else reject(canAddProjectMember(pr, targetWs, fields.role as TRole));
        if (projectRole(sql, targetId, projectId) !== null) throw new Rejection(409, "already_a_member");
      } else if (op.type === "update" && Object.keys(fields).every((field) => field === "watch_level")) {
        // A watch level is each person's own choice, and changes nothing anyone else sees.
        if (targetId !== actorId) throw new Rejection(403, "own_watch_level_only");
        return { fields: { ...fields, ...stamp }, projectId, ownerId: null, resync };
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
        if (existing?.is_triage === 1) throw new Rejection(400, "cannot_delete_triage_state");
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
        if (pr === null) throw new Rejection(403, "not_a_project_member");
        if (pr < ROLE.MEMBER && project.inbox_view !== 1) throw new Rejection(403, "member_required");
        const triageState = one(sql, "SELECT id FROM states WHERE project_id = ? AND is_triage = 1", projectId);
        if (pr < ROLE.MEMBER && triageState) {
          fields.state_id = triageState.id;
        } else {
          fields.state_id ??= one(sql, "SELECT id FROM states WHERE project_id = ? AND is_default = 1", projectId)?.id;
        }
        if (fields.state_id === undefined) throw new Rejection(400, "project_has_no_default_state");
        fields.priority ??= "none";
        // Nobody picked: the project's default assignee, unless they have left the project.
        if (
          typeof project.default_assignee === "string" &&
          (fields.assignee_ids ?? "[]") === "[]" &&
          projectRole(sql, project.default_assignee, projectId) !== null
        ) {
          fields.assignee_ids = JSON.stringify([project.default_assignee]);
        }
        fields.sla_started_at = startsSla(project, fields.priority) ? nowSeconds : null;
        fields.sort_order ??= nextSortOrder(sql, "work_items", projectId);
        fields.sequence_id = lastItemNumber(sql, projectId) + 1;
      } else {
        // A guest who cannot see an item cannot touch it, whatever the role rules say.
        if (!canSeeWorkItem(pr, project.guest_view_all_features === 1, isCreator))
          throw new Rejection(404, "work_item_not_found");
        reject(op.type === "update" ? canUpdateWorkItem(pr, isCreator) : canDeleteWorkItem(pr, isCreator));
        if ((pr === null || pr < ROLE.MEMBER) && "state_id" in fields && fields.state_id !== existing?.state_id) {
          throw new Rejection(403, "member_required");
        }
        if (typeof fields.description_html === "string")
          fields.description_html = withOtherDescription(sql, actorId, op, fields.description_html);
      }
      // Moving work in or out of cycles and modules needs
      // admin or member, even for a guest editing their own item.
      if ("cycle_id" in fields || "module_ids" in fields) reject(canManagePlanning(pr));
      // Archiving and restoring is planning work too.
      // The server sets the time, and records the change in the item's agile history.
      const followUps: NonNullable<TPrepared["followUps"]> = [];
      if ("archived_at" in fields) {
        reject(canManagePlanning(pr));
        const archiving = fields.archived_at !== null;
        if (archiving) fields.archived_at = nowSeconds;
        if (existing && archiving !== (existing.archived_at !== null)) {
          followUps.push({
            type: "create",
            entity: "agile_change",
            entityId: crypto.randomUUID(),
            fields: {
              project_id: projectId,
              work_item_id: op.entityId,
              // The agile version is not bumped: an archived item is hidden, so no
              // one can be editing it against a stale version.
              version: Number(one(sql, "SELECT version FROM agile_items WHERE id = ?", op.entityId)?.version ?? 0),
              changes: JSON.stringify({ archived: { before: !archiving, after: archiving } }),
              created_by: actorId,
              created_at: nowSeconds,
              updated_at: nowSeconds,
            },
          });
        }
      }
      // A new priority restarts the SLA clock, or stops it when that priority has no hours.
      if (op.type === "update" && "priority" in fields && fields.priority !== existing?.priority) {
        fields.sla_started_at = startsSla(project, fields.priority) ? nowSeconds : null;
      }
      if (op.type !== "delete") {
        checkWorkItemRefs(sql, projectId, op.entityId, fields, utcDate(nowSeconds), existing);
        checkDates(fields.start_date ?? existing?.start_date, fields.target_date ?? existing?.target_date);
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId, resync, followUps };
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
          // Only finished work is archived.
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

    case "section": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      reject(canManagePlanning(projectRole(sql, actorId, projectId)));
      if (op.type === "create" && fields.sort_order === undefined)
        fields.sort_order = nextSortOrder(sql, "sections", projectId);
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
        if (typeof fields.parent_id === "string") {
          const parent = rowOf(sql, "comment", fields.parent_id);
          if (!parent || String(parent.work_item_id) !== workItemId) {
            throw new InvalidField("parent_id", "must be a comment on this work item");
          }
        }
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
    case "work_item_relation": {
      // Admins and members relate work items they can see.
      if (op.type === "update") throw new Rejection(400, "relation_cannot_change");
      const itemId = String(existing?.work_item_id ?? fields.work_item_id);
      const item = rowOf(sql, "work_item", itemId);
      if (!item) throw new Rejection(404, "work_item_not_found");
      const projectId = String(item.project_id);
      const pr = projectRole(sql, actorId, projectId);
      const seesItem = (row: TRow) => {
        const rowProject = rowOf(sql, "project", String(row.project_id));
        const role = projectRole(sql, actorId, String(row.project_id));
        return canSeeWorkItem(role, rowProject?.guest_view_all_features === 1, row.created_by === actorId);
      };
      if (!seesItem(item)) throw new Rejection(404, "work_item_not_found");
      reject(canCreateWorkItem(pr));
      if (op.type === "create") {
        const related = rowOf(sql, "work_item", String(fields.related_id));
        if (!related || !seesItem(related)) throw new InvalidField("related_id", "must be a work item you can see");
        if (related.id === item.id) throw new InvalidField("related_id", "cannot be the same work item");
        const symmetric = fields.relation_type !== "blocked_by";
        const clash = sql
          .exec(
            `SELECT 1 FROM work_item_relations WHERE relation_type = ? AND
             ((work_item_id = ? AND related_id = ?) OR (? AND work_item_id = ? AND related_id = ?))`,
            fields.relation_type,
            item.id,
            related.id,
            symmetric ? 1 : 0,
            related.id,
            item.id
          )
          .toArray();
        if (clash.length > 0) throw new Rejection(409, "relation_exists");
        fields.project_id = projectId;
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId,
        ownerId: String(item.created_by),
        resync,
      };
    }
    case "estimate":
    case "estimate_point": {
      // Project admins set up and change estimate systems; everyone in the project sees them.
      const estimate =
        op.entity === "estimate"
          ? undefined
          : rowOf(sql, "estimate", String(existing?.estimate_id ?? fields.estimate_id));
      if (op.entity === "estimate_point" && !estimate) throw new Rejection(404, "estimate_not_found");
      const projectId = String(existing?.project_id ?? estimate?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      reject(canEditProject(ws, projectRole(sql, actorId, projectId)));
      if (op.type === "create") fields.project_id = projectId;
      const followUps: NonNullable<TPrepared["followUps"]> = [];
      // One estimate system is in use at a time.
      if (op.entity === "estimate" && fields.last_used === 1) {
        for (const other of sql
          .exec("SELECT id FROM estimates WHERE project_id = ? AND id <> ? AND last_used = 1", projectId, op.entityId)
          .toArray()) {
          followUps.push({ type: "update", entity: "estimate", entityId: String(other.id), fields: { last_used: 0 } });
        }
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId,
        ownerId: null,
        resync,
        ...(followUps.length > 0 ? { followUps } : {}),
      };
    }
    case "page": {
      // Admins and members write docs; a private doc is its owner's and the people they
      // share it with (to view or to edit); a locked doc changes only to be unlocked; the owner
      // sets access and sharing; the owner or an admin locks, archives and deletes, and only an
      // archived doc is deleted. Standalone docs have project_id = null and follow workspace role.
      const rawProject = existing ? existing.project_id : fields.project_id;
      const projectId = rawProject ? String(rawProject) : null;
      if (op.type === "create" && fields.project_id === undefined) fields.project_id = null;
      const project = projectId ? rowOf(sql, "project", projectId) : undefined;
      if (projectId && !project) throw new Rejection(404, "project_not_found");
      const pr = projectId ? projectRole(sql, actorId, projectId) : workspaceRole(sql, actorId);
      const guestViewAll = project ? project.guest_view_all_features === 1 : false;
      const ownerId = String(existing?.owned_by ?? actorId);
      const isOwner = ownerId === actorId;
      if (op.type === "create") {
        if (projectId === null) {
          if (pr === null) throw new Rejection(403, "workspace_member_required");
          if (pr < ROLE.MEMBER) throw new Rejection(403, "member_required");
        } else {
          reject(canCreateWorkItem(pr));
        }
        fields.owned_by = actorId;
      } else {
        const share = pageShare(existing, actorId);
        if (!canSeeView(pr, guestViewAll, existing?.access === 0, isOwner || !!share)) {
          throw new Rejection(404, "page_not_found");
        }
        if (projectId === null) {
          if (pr === null || pr < ROLE.MEMBER) throw new Rejection(403, "member_required");
        } else {
          reject(canCreateWorkItem(pr));
        }
        // Someone a private doc was shared with to view reads it only.
        if (existing?.access !== 0 && !isOwner && share !== "edit") throw new Rejection(403, "page_read_only");
        const ownerOrAdmin = isOwner || pr === ROLE.ADMIN;
        if (op.type === "delete") {
          if (!ownerOrAdmin) throw new Rejection(403, "owner_or_admin_required");
          if (existing?.archived_at === null) throw new Rejection(400, "archive_first");
        } else {
          const unlocking = fields.is_locked === 0;
          if (existing?.is_locked === 1 && !unlocking) throw new Rejection(400, "page_locked");
          if (("is_locked" in fields || "archived_at" in fields) && !ownerOrAdmin) {
            throw new Rejection(403, "owner_or_admin_required");
          }
          const sharing = "shared_with" in fields && fields.shared_with !== existing?.shared_with;
          if (("access" in fields && fields.access !== existing?.access) || sharing) {
            if (!isOwner) throw new Rejection(403, "owner_required");
            // Public to private or back, or shared with someone else: the doc appears or
            // disappears for others.
            const rowsToNotify = projectId
              ? sql.exec("SELECT user_id FROM project_members WHERE project_id = ?", projectId).toArray()
              : sql.exec("SELECT user_id FROM members").toArray();
            for (const row of rowsToNotify) {
              if (row.user_id !== actorId) resync.push(String(row.user_id));
            }
          }
        }
      }
      if (
        typeof fields.slug === "string" &&
        one(
          sql,
          projectId
            ? "SELECT 1 FROM pages WHERE project_id = ? AND slug = ? AND id <> ?"
            : "SELECT 1 FROM pages WHERE project_id IS NULL AND slug = ? AND id <> ?",
          ...(projectId ? [projectId, fields.slug, op.entityId] : [fields.slug, op.entityId])
        )
      ) {
        throw new Rejection(409, "slug_taken");
      }
      // Only members of the doc's project (or workspace for standalone), other than its owner, are shared with.
      if (typeof fields.shared_with === "string") {
        for (const userId of Object.keys(JSON.parse(fields.shared_with) as object)) {
          const role = projectId ? projectRole(sql, userId, projectId) : workspaceRole(sql, userId);
          if (userId === ownerId || role === null) {
            throw new InvalidField(
              "shared_with",
              projectId ? "must name other members of this project" : "must name other workspace members"
            );
          }
        }
      }
      if (typeof fields.parent_id === "string") {
        refuseLoop(sql, "pages", op.entityId, fields.parent_id);
        const foundParent = one(
          sql,
          projectId
            ? "SELECT 1 FROM pages WHERE id = ? AND project_id = ?"
            : "SELECT 1 FROM pages WHERE id = ? AND project_id IS NULL",
          ...(projectId ? [fields.parent_id, projectId] : [fields.parent_id])
        );
        if (!foundParent) {
          throw new InvalidField(
            "parent_id",
            projectId ? "must be a page of this project" : "must be a standalone page"
          );
        }
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId, resync };
    }
    case "intake_item": {
      // Admins and members file work into a project's intake and triage it.
      const workItemId = String(existing?.work_item_id ?? fields.work_item_id);
      const item = rowOf(sql, "work_item", workItemId);
      if (!item) throw new Rejection(404, "work_item_not_found");
      const projectId = String(item.project_id);
      const project = rowOf(sql, "project", projectId);
      const pr = projectRole(sql, actorId, projectId);
      if (!canSeeWorkItem(pr, project?.guest_view_all_features === 1, item.created_by === actorId)) {
        throw new Rejection(404, "work_item_not_found");
      }
      if (op.type === "create") {
        if (pr === null) throw new Rejection(403, "not_a_project_member");
        if (project?.inbox_view !== 1) throw new Rejection(400, "intake_disabled");
        if (pr < ROLE.MEMBER && item.created_by !== actorId) throw new Rejection(403, "creator_required");
        if (one(sql, "SELECT 1 FROM intake_items WHERE work_item_id = ?", workItemId)) {
          throw new Rejection(409, "already_in_intake");
        }
        fields.project_id = projectId;
        fields.status ??= -2;
        if (pr < ROLE.MEMBER && fields.status !== -2) throw new Rejection(403, "member_required");
      } else {
        reject(canCreateWorkItem(pr));
      }
      if (typeof fields.duplicate_to === "string") {
        if (fields.duplicate_to === workItemId)
          throw new InvalidField("duplicate_to", "cannot be the work item itself");
        if (!one(sql, "SELECT 1 FROM work_items WHERE id = ? AND project_id = ?", fields.duplicate_to, projectId)) {
          throw new InvalidField("duplicate_to", "must be a work item of this project");
        }
      }
      const followUps: NonNullable<TPrepared["followUps"]> = [];
      if (op.type === "update" && fields.status === 1 && existing?.status !== 1) {
        // When accepted, if the work item is currently in a triage state, move it to project default state
        const currentState = one(sql, "SELECT is_triage FROM states WHERE id = ?", item.state_id);
        if (currentState?.is_triage === 1) {
          const defaultState = one(sql, "SELECT id FROM states WHERE project_id = ? AND is_default = 1", projectId);
          if (defaultState) {
            followUps.push({
              type: "update",
              entity: "work_item",
              entityId: workItemId,
              fields: { state_id: defaultState.id, updated_at: nowSeconds },
            });
          }
        }
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId,
        ownerId: String(item.created_by),
        resync,
        ...(followUps.length > 0 ? { followUps } : {}),
      };
    }
    case "favorite": {
      // Anyone in the workspace keeps their own favourites; nobody sees another's.
      if (workspaceRole(sql, actorId) === null) throw new Rejection(403, "workspace_member_required");
      if (existing && existing.user_id !== actorId) throw new Rejection(404, "favorite_not_found");
      if (op.type === "create") {
        const isFolder = fields.entity_type === "folder";
        if (isFolder) {
          if (!String(fields.name ?? "").trim()) throw new InvalidField("name", "a folder needs a name");
          fields.entity_identifier = null;
          fields.project_id = null;
        } else {
          if (typeof fields.entity_identifier !== "string") throw new InvalidField("entity_identifier", "required");
          // A project favourite names the project itself.
          if (fields.entity_type === "project") fields.project_id = fields.entity_identifier;
          const isStandalonePage =
            fields.entity_type === "page" && (fields.project_id === null || fields.project_id === undefined);
          if (isStandalonePage) {
            const target = rowOf(sql, "page", fields.entity_identifier);
            if (!target || target.project_id !== null || !canSeePage(sql, actorId, target)) {
              throw new InvalidField("project_id", "must be a project you belong to");
            }
            fields.project_id = null;
          } else if (typeof fields.project_id !== "string" || projectRole(sql, actorId, fields.project_id) === null) {
            throw new InvalidField("project_id", "must be a project you belong to");
          }
          const taken = one(
            sql,
            "SELECT 1 FROM favorites WHERE user_id = ? AND entity_identifier = ?",
            actorId,
            fields.entity_identifier
          );
          if (taken) throw new Rejection(409, "favorite_exists");
        }
        fields.user_id = actorId;
      }
      if (typeof fields.parent_id === "string") {
        const folder = one(
          sql,
          "SELECT 1 FROM favorites WHERE id = ? AND user_id = ? AND entity_type = 'folder'",
          fields.parent_id,
          actorId
        );
        if (!folder) throw new InvalidField("parent_id", "must be one of your folders");
        refuseLoop(sql, "favorites", op.entityId, fields.parent_id);
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId: null,
        ownerId: actorId,
        resync,
      };
    }
    case "reaction": {
      // Anyone who can see a work item may react to it or to its comments. A
      // reaction is added or removed (its fields are create-only), only by the person who made it.
      if (existing && existing.user_id !== actorId) throw new Rejection(404, "reaction_not_found");
      const workItemId = String(existing?.work_item_id ?? fields.work_item_id);
      const item = rowOf(sql, "work_item", workItemId);
      if (!item) throw new Rejection(404, "work_item_not_found");
      const projectId = String(item.project_id);
      const project = rowOf(sql, "project", projectId);
      const pr = projectRole(sql, actorId, projectId);
      if (!canSeeWorkItem(pr, project?.guest_view_all_features === 1, item.created_by === actorId)) {
        throw new Rejection(404, "work_item_not_found");
      }
      if (op.type === "create") {
        const commentId = fields.comment_id ?? null;
        if (commentId !== null) {
          const comment = rowOf(sql, "comment", String(commentId));
          if (!comment || comment.work_item_id !== workItemId) throw new Rejection(404, "comment_not_found");
        }
        const taken = one(
          sql,
          "SELECT 1 FROM reactions WHERE work_item_id = ? AND coalesce(comment_id, '') = ? AND user_id = ? AND reaction = ?",
          workItemId,
          commentId ?? "",
          actorId,
          fields.reaction
        );
        if (taken) throw new Rejection(409, "reaction_exists");
        fields.project_id = projectId;
        fields.user_id = actorId;
        fields.comment_id = commentId;
      }
      // Seen like a comment: by whoever can see the work item (ownerId is its creator).
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId,
        ownerId: String(item.created_by),
        resync,
      };
    }
    case "work_item_subscription": {
      // Anyone who can see a work item chooses for themselves whether to follow it.
      if (existing && existing.user_id !== actorId) throw new Rejection(404, "subscription_not_found");
      const workItemId = String(existing?.work_item_id ?? fields.work_item_id);
      const item = rowOf(sql, "work_item", workItemId);
      if (!item) throw new Rejection(404, "work_item_not_found");
      const projectId = String(item.project_id);
      const project = rowOf(sql, "project", projectId);
      const pr = projectRole(sql, actorId, projectId);
      if (!canSeeWorkItem(pr, project?.guest_view_all_features === 1, item.created_by === actorId)) {
        throw new Rejection(404, "work_item_not_found");
      }
      if (op.type === "create") {
        const taken = one(
          sql,
          "SELECT 1 FROM work_item_subscriptions WHERE work_item_id = ? AND user_id = ?",
          workItemId,
          actorId
        );
        if (taken) throw new Rejection(409, "subscription_exists");
        fields.project_id = projectId;
        fields.user_id = actorId;
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId,
        ownerId: actorId,
        resync,
      };
    }
    case "work_item_link":
    case "work_item_attachment": {
      // Admins and members add them to work items they
      // can see; admins or whoever added one change or remove it. Attachments cannot change.
      if (op.entity === "work_item_attachment" && op.type === "update") {
        throw new Rejection(400, "attachment_cannot_change");
      }
      const workItemId = String(existing?.work_item_id ?? fields.work_item_id);
      const item = rowOf(sql, "work_item", workItemId);
      if (!item) throw new Rejection(404, "work_item_not_found");
      const projectId = String(item.project_id);
      const project = rowOf(sql, "project", projectId);
      const pr = projectRole(sql, actorId, projectId);
      if (!canSeeWorkItem(pr, project?.guest_view_all_features === 1, item.created_by === actorId)) {
        throw new Rejection(404, "work_item_not_found");
      }
      if (op.type === "create") {
        reject(canCreateWorkItem(pr));
        if (op.entity === "work_item_attachment") {
          const workspaceId = String(one(sql, "SELECT id FROM workspace WHERE singleton = 1")?.id ?? "");
          const key = String(fields.file_key);
          if (!key.startsWith(workspacePrefix(workspaceId)) || key.includes("..")) {
            throw new InvalidField("file_key", "must be a file uploaded to this workspace");
          }
          if (isImageFile(String(fields.content_type), String(fields.name))) {
            throw new InvalidField("content_type", "images can't be attached");
          }
        }
        fields.project_id = projectId;
      } else {
        reject(canEditComment(pr, existing?.created_by === actorId));
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId,
        ownerId: String(item.created_by),
        resync,
      };
    }
    case "checklist_item": {
      // Checklist lines: whoever sees the work item sees them; admins and members add, tick, edit
      // and remove any of them. Guests cannot, as with links.
      const workItemId = String(existing?.work_item_id ?? fields.work_item_id);
      const item = rowOf(sql, "work_item", workItemId);
      if (!item) throw new Rejection(404, "work_item_not_found");
      const projectId = String(item.project_id);
      const project = rowOf(sql, "project", projectId);
      const pr = projectRole(sql, actorId, projectId);
      if (!canSeeWorkItem(pr, project?.guest_view_all_features === 1, item.created_by === actorId)) {
        throw new Rejection(404, "work_item_not_found");
      }
      reject(canCreateWorkItem(pr));
      if (op.type === "create") {
        fields.project_id = projectId;
        fields.done ??= 0;
        fields.sort_order ??=
          Number(
            one(sql, "SELECT coalesce(max(sort_order), 0) AS m FROM checklist_items WHERE work_item_id = ?", workItemId)
              ?.m
          ) + 65_535;
      }
      return {
        fields: op.type === "delete" ? {} : { ...fields, ...stamp },
        projectId,
        ownerId: String(item.created_by),
        resync,
      };
    }
    case "automation_rule": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      if (pr === null || pr < ROLE.ADMIN) throw new Rejection(403, "project_admin_required");
      // The agent runs on the credit of the rule's creator. Others may only switch such a rule off, or delete it.
      if (
        op.type === "update" &&
        existing?.created_by !== actorId &&
        [existing?.actions, fields.actions].some(asksAgent)
      ) {
        const isSwitchingOff = Object.keys(fields).every((key) => key === "enabled") && fields.enabled === 0;
        if (!isSwitchingOff) throw new Rejection(403, "rule_creator_required");
      }
      if (op.type === "create") {
        fields.enabled ??= 1;
        fields.trigger ??= "{}";
        fields.conditions ??= "[]";
        fields.actions ??= "[]";
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }
    case "recurring_work_item": {
      const projectId = String(existing?.project_id ?? fields.project_id);
      if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
      const pr = projectRole(sql, actorId, projectId);
      if (pr === null || pr < ROLE.MEMBER) throw new Rejection(403, "member_required");
      if (op.type !== "delete") {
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
          if (projectRole(sql, userId, projectId) === null) {
            throw new InvalidField("assignee_ids", "must be project members");
          }
        }
      }
      if (op.type === "create") {
        fields.description_html ??= "";
        fields.priority ??= "none";
        fields.assignee_ids ??= "[]";
        fields.label_ids ??= "[]";
        fields.interval ??= 1;
        fields.enabled ??= 1;
      }
      return { fields: op.type === "delete" ? {} : { ...fields, ...stamp }, projectId, ownerId: null, resync };
    }
    default:
      return prepareFeature(op.entity, { sql, actorId, op, fields, existing, stamp, nowSeconds });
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

// Visibility (server)

/**
 * A project's members and roles, as one row of JSON. Reading rows one at a time through the
 * Durable Object SQL API costs a fixed amount per row, and this runs for every change; one JSON
 * row keeps the cost flat as the project grows.
 */
const projectMembers = (sql: TSqlLike, projectId: string): [string, TRole][] =>
  JSON.parse(
    String(
      sql
        .exec(
          "SELECT coalesce(json_group_array(json_array(user_id, role)), '[]') AS m FROM project_members WHERE project_id = ?",
          projectId
        )
        .toArray()[0]?.m ?? "[]"
    )
  ) as [string, TRole][];

/** Workspace members who may see this committed operation, given the current rows. */
export const audienceOf = (
  sql: TSqlLike,
  entity: TEntity,
  projectId: string | null,
  ownerId: string | null,
  entityId?: string
): Set<string> => {
  const users = new Set<string>();
  if (entity === "favorite") return ownerId ? new Set([ownerId]) : users;
  const page = entity === "page" && entityId ? rowOf(sql, "page", entityId) : undefined;
  // A standalone doc belongs to the workspace, not to a project.
  if (entity === "page" && !projectId) {
    for (const row of sql.exec("SELECT user_id, role FROM members").toArray()) {
      const userId = String(row.user_id);
      if (canSeeView(row.role as TRole, false, page?.access === 0, ownerId === userId || !!pageShare(page, userId))) {
        users.add(userId);
      }
    }
    return users;
  }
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
  if (entity === "notification" || entity === "work_item_subscription") return ownerId ? new Set([ownerId]) : users;
  // A deleted view's row is gone: the "before" audience (taken while it existed) covers it.
  const view = entity === "view" && entityId ? rowOf(sql, "view", entityId) : undefined;
  for (const [userId, pr] of projectMembers(sql, projectId)) {
    const visible =
      entity === "work_item" || HANGS_OFF_WORK_ITEM.has(entity)
        ? canSeeWorkItem(pr, guestViewAll, ownerId === userId)
        : entity === "view"
          ? canSeeView(pr, guestViewAll, view?.access === 1, ownerId === userId)
          : entity === "page"
            ? canSeeView(pr, guestViewAll, page?.access === 0, ownerId === userId || !!pageShare(page, userId))
            : entity === "automation_rule" || entity === "recurring_work_item"
              ? pr !== null && pr >= ROLE.MEMBER
              : isFeature(entity)
                ? canSeeFeature(entity, pr)
                : canSeeProjectContent(pr);
    if (visible) users.add(userId);
  }
  return users;
};

/**
 * Snapshot tables with no index on project_id. Asking for each project's rows in turn would scan the
 * whole table once per project, so they are read in one pass for all projects.
 */
const UNINDEXED_BY_PROJECT = new Set<TEntity>([
  "comment",
  "work_item_relation",
  "work_item_link",
  "work_item_attachment",
  "intake_item",
  "checklist_item",
  "work_item_activity",
  "work_item_subscription",
  "estimate",
  "estimate_point",
  "goal_metric",
  "board_card",
  "agile_change",
  "vote",
  "agile_delivery",
]);

const groupByProject = (rows: TRow[]) => {
  const byProject = new Map<unknown, TRow[]>();
  for (const row of rows) {
    const group = byProject.get(row.project_id);
    if (group) group.push(row);
    else byProject.set(row.project_id, [row]);
  }
  return byProject;
};

/** Reads an entity's rows one project at a time, for a snapshot of these projects. */
const projectRowReader = (sql: TSqlLike, projectIds: string[]) => {
  const wanted = JSON.stringify(projectIds);
  const passes = new Map<TEntity, Map<unknown, TRow[]>>();
  return (entity: TEntity, projectId: string): TRow[] => {
    if (!UNINDEXED_BY_PROJECT.has(entity)) {
      return sql.exec(`SELECT * FROM ${TABLE[entity]} WHERE project_id = ?`, projectId).toArray();
    }
    let rows = passes.get(entity);
    if (!rows) {
      const order = entity === "work_item_activity" ? " ORDER BY created_at, id" : "";
      rows = groupByProject(
        sql
          .exec(`SELECT * FROM ${TABLE[entity]} WHERE project_id IN (SELECT value FROM json_each(?))${order}`, wanted)
          .toArray()
      );
      passes.set(entity, rows);
    }
    return rows.get(projectId) ?? [];
  };
};

/** Every row the user may see, for a full snapshot. */
export const snapshotFor = (sql: TSqlLike, userId: string) => {
  const ws = workspaceRole(sql, userId);
  const out = Object.fromEntries(ENTITIES.map((entity) => [entity, [] as TRow[]])) as Record<TEntity, TRow[]>;
  if (ws === null) return out;
  // Row by row: spreading a large table into push() would overflow the stack.
  const add = (entity: TEntity, rows: TRow[], visible: (row: TRow) => boolean = () => true) => {
    for (const row of rows) if (visible(row)) out[entity].push(row);
  };
  add("favorite", sql.exec("SELECT * FROM favorites WHERE user_id = ?", userId).toArray());
  const open: { project: TRow; projectId: string; pr: TRole | null }[] = [];
  for (const project of sql.exec("SELECT * FROM projects ORDER BY created_at").toArray()) {
    const projectId = String(project.id);
    const pr = projectRole(sql, userId, projectId);
    if (!canSeeProject(ws, pr, Number(project.network))) continue;
    out.project.push(project);
    if (canSeeProjectContent(pr)) open.push({ project, projectId, pr });
  }
  const rowsOf = projectRowReader(
    sql,
    open.map(({ projectId }) => projectId)
  );
  const notifications = groupByProject(sql.exec("SELECT * FROM notifications WHERE receiver_id = ?", userId).toArray());
  for (const { project, projectId, pr } of open) {
    const guestViewAll = project.guest_view_all_features === 1;
    for (const entity of ["project_member", "state", "label", "section", "cycle", "module"] as const) {
      add(entity, rowsOf(entity, projectId));
    }
    add("notification", notifications.get(projectId) ?? []);
    add("view", rowsOf("view", projectId), (view) =>
      canSeeView(pr, guestViewAll, view.access === 1, view.created_by === userId)
    );
    add("page", rowsOf("page", projectId), (page) =>
      canSeeView(pr, guestViewAll, page.access === 0, page.owned_by === userId || !!pageShare(page, userId))
    );
    const items = rowsOf("work_item", projectId).filter((item) =>
      canSeeWorkItem(pr, guestViewAll, item.created_by === userId)
    );
    add("work_item", items);
    for (const entity of FEATURES) if (canSeeFeature(entity, pr)) add(entity, rowsOf(entity, projectId));
    if (pr !== null && pr >= ROLE.MEMBER) {
      add("automation_rule", rowsOf("automation_rule", projectId));
      add("recurring_work_item", rowsOf("recurring_work_item", projectId));
    }
    add("estimate", rowsOf("estimate", projectId));
    add("estimate_point", rowsOf("estimate_point", projectId));
    const visibleItems = new Set(items.map((item) => item.id));
    for (const entity of [
      "comment",
      "reaction",
      "work_item_relation",
      "work_item_link",
      "work_item_attachment",
      "intake_item",
      "checklist_item",
      "work_item_activity",
    ] as const) {
      add(entity, rowsOf(entity, projectId), (row) => visibleItems.has(row.work_item_id));
    }
    add(
      "work_item_subscription",
      rowsOf("work_item_subscription", projectId),
      (row) => row.user_id === userId && visibleItems.has(row.work_item_id)
    );
  }
  add("page", sql.exec("SELECT * FROM pages WHERE project_id IS NULL").toArray(), (page) =>
    canSeeView(ws, false, page.access === 0, page.owned_by === userId || !!pageShare(page, userId))
  );
  return out;
};

/**
 * Whether an old logged operation may be replayed to the user during catch-up. Once a doc, view or
 * project is gone, nothing says who could see it, so only its delete is replayed (a copy that has it
 * drops it): the earlier operations carry its name and text.
 */
export const mayReplay = (
  sql: TSqlLike,
  userId: string,
  type: TOpType,
  entity: TEntity,
  projectId: string | null,
  ownerId: string | null,
  entityId?: string
) => {
  if (entity === "favorite") return ownerId === userId;
  if (entity === "page" && !projectId) {
    const ws = workspaceRole(sql, userId);
    if (ws === null) return false;
    const page = entityId ? rowOf(sql, "page", entityId) : undefined;
    if (!page) return type === "delete";
    return canSeeView(ws, false, page.access === 0, ownerId === userId || !!pageShare(page, userId));
  }
  if (!projectId || entity === "time_entry") return false;
  if (entity === "notification" || entity === "work_item_subscription") return ownerId === userId;
  const pr = projectRole(sql, userId, projectId);
  const project = rowOf(sql, "project", projectId);
  if (entity === "project") {
    return project ? canSeeProject(workspaceRole(sql, userId), pr, Number(project.network)) : type === "delete";
  }
  if (!project || pr === null) return false;
  if (entity === "automation_rule" || entity === "recurring_work_item") return pr >= ROLE.MEMBER;
  if (entity === "work_item" || HANGS_OFF_WORK_ITEM.has(entity))
    return canSeeWorkItem(pr, project.guest_view_all_features === 1, ownerId === userId);
  if (isFeature(entity)) return canSeeFeature(entity, pr);
  if (entity === "page") {
    const page = entityId ? rowOf(sql, "page", entityId) : undefined;
    if (!page) return type === "delete";
    return canSeeView(
      pr,
      project.guest_view_all_features === 1,
      page.access === 0,
      ownerId === userId || !!pageShare(page, userId)
    );
  }
  if (entity === "view") {
    const view = entityId ? rowOf(sql, "view", entityId) : undefined;
    if (!view) return type === "delete";
    return canSeeView(pr, project.guest_view_all_features === 1, view.access === 1, ownerId === userId);
  }
  return true;
};
