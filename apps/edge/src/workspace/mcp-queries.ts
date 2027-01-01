// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Reads for the MCP tools that REST v1 has no route for: search across projects, one work item with
// everything attached to it, docs, goals and intake. Visibility uses the same rules as the app
// (permissions.ts, canSeePage). Rows come back small: chosen fields only, empty ones left out.

import type { TRow, TSqlLike } from "@incursion/edge-sync";
import { fail, ok, type TResult } from "../sql";
import { pageAccess } from "./pages";
import { canSeePlanningTools, canSeeProject, canSeeProjectContent, canSeeWorkItem, type TRole } from "./permissions";
import { formatRestRow, resolveProjectRow } from "./rest";
import { canSeePage, projectRole, Rejection, rowOf } from "./sync/rows";

/** `base` is the workspace's address in the app, for links. */
export type TMcpActor = { sql: TSqlLike; actorId: string; wsRole: TRole | null; base: string };
type TArgs = Record<string, unknown>;

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

/** The named fields of a row that have a value, with ids parsed and times as ISO text. */
export const pick = (row: TRow, fields: readonly string[]): TRow => {
  const formatted = formatRestRow(row);
  const out: TRow = {};
  for (const field of fields) {
    const value = formatted[field];
    if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) continue;
    out[field] = value;
  }
  return out;
};

/**
 * One page of a list. ponytail: the cursor is a position, so a change between two calls can shift
 * the pages; use a keyset cursor if that matters.
 */
export const paged = <T>(items: T[], args: TArgs): { items: T[]; next_cursor?: string } => {
  const { start, limit } = pageWindow(args);
  const end = start + limit;
  return { items: items.slice(start, end), ...(items.length > end ? { next_cursor: String(end) } : {}) };
};

const pageWindow = (args: TArgs) => {
  const limit = Math.min(Math.max(Number(args.limit ?? PAGE_SIZE), 1), MAX_PAGE_SIZE);
  const start = Number(args.cursor ?? 0);
  if (!Number.isSafeInteger(start) || start < 0) throw new Rejection(400, "invalid_cursor");
  return { start, limit };
};

const iso = (seconds: unknown) => (typeof seconds === "number" ? new Date(seconds * 1000).toISOString() : undefined);

/** A project whose contents this person may read, and their role in it. */
const openProject = ({ sql, actorId, wsRole }: TMcpActor, ref: unknown) => {
  const project = resolveProjectRow(sql, String(ref));
  const pr = project ? projectRole(sql, actorId, String(project.id)) : null;
  if (!project || !canSeeProject(wsRole, pr, Number(project.network))) throw new Rejection(404, "project_not_found");
  if (!canSeeProjectContent(pr)) throw new Rejection(403, "project_access_denied");
  return { project, pr };
};

/** Goals, epics and the like: project admins and members only. */
const planningProject = (actor: TMcpActor, ref: unknown) => {
  const found = openProject(actor, ref);
  if (!canSeePlanningTools(found.pr)) throw new Rejection(403, "member_required");
  return found;
};

// Work items

const ITEM_FIELDS = [
  "id",
  "key",
  "url",
  "project_id",
  "sequence_id",
  "name",
  "state",
  "state_group",
  "state_id",
  "priority",
  "kind",
  "epic_ids",
  "assignee_ids",
  "label_ids",
  "parent_id",
  "cycle_id",
  "module_ids",
  "start_date",
  "target_date",
  "archived",
  "created_by",
  "created_at",
  "updated_at",
];

const KIND = "coalesce(a.kind, CASE WHEN w.parent_id IS NULL THEN 'story' ELSE 'task' END)";
const ITEM_SELECT = `SELECT w.*, s.name AS state, s.state_group, p.identifier, p.guest_view_all_features,
    ${KIND} AS kind,
    coalesce(a.epic_ids, '[]') AS epic_ids
  FROM work_items w JOIN projects p ON p.id = w.project_id
  LEFT JOIN states s ON s.id = w.state_id LEFT JOIN agile_items a ON a.id = w.id`;

const itemRole = ({ sql, actorId }: TMcpActor, row: TRow) => projectRole(sql, actorId, String(row.project_id));

const seesItem = (actor: TMcpActor, row: TRow, pr = itemRole(actor, row)) =>
  canSeeWorkItem(pr, row.guest_view_all_features === 1, row.created_by === actor.actorId);

const keyOf = (row: TRow) => `${String(row.identifier)}-${String(row.sequence_id)}`;

const itemView = (actor: TMcpActor, row: TRow, pr: TRole | null): TRow => {
  const planning = canSeePlanningTools(pr);
  const key = keyOf(row);
  return pick(
    {
      ...row,
      key,
      url: `${actor.base}/browse/${key}/`,
      archived: row.archived_at === null ? null : true,
      kind: planning ? row.kind : null,
      epic_ids: planning ? JSON.parse(String(row.epic_ids)) : null,
    },
    ITEM_FIELDS
  );
};

const brief = (row: TRow): TRow => pick({ ...row, key: keyOf(row) }, ["id", "key", "name", "state", "state_group"]);

/** Search and filter, in one project or in every project the person is in. Newest change first. */
const workItems = (actor: TMcpActor, args: TArgs) => {
  const { sql, actorId } = actor;
  const planning = args.kind !== undefined || args.epic_id !== undefined;
  const roles = new Map<string, TRole>();
  if (args.project_id !== undefined) {
    const { project, pr } = planning ? planningProject(actor, args.project_id) : openProject(actor, args.project_id);
    roles.set(String(project.id), pr!);
  } else {
    for (const project of sql.exec("SELECT id FROM projects WHERE archived_at IS NULL").toArray()) {
      const pr = projectRole(sql, actorId, String(project.id));
      if (canSeeProjectContent(pr) && (!planning || canSeePlanningTools(pr))) roles.set(String(project.id), pr!);
    }
  }

  const where = ["w.project_id IN (SELECT value FROM json_each(?))"];
  const bindings: unknown[] = [JSON.stringify([...roles.keys()])];
  const add = (condition: string, ...values: unknown[]) => {
    where.push(condition);
    bindings.push(...values);
  };
  // Requests still in intake are listed there, as in the app.
  add("w.id NOT IN (SELECT work_item_id FROM intake_items WHERE status <> 1)");
  if (args.include_archived !== true) add("w.archived_at IS NULL");
  for (const column of ["state_id", "priority", "cycle_id", "created_by"])
    if (args[column] !== undefined) add(`w.${column} = ?`, args[column]);
  if (args.parent_id !== undefined) add("w.parent_id = ?", findItem(actor, args.parent_id, args.project_id).row.id);
  if (args.state_group !== undefined) add("s.state_group = ?", args.state_group);
  if (args.assignee_id === "none") add("w.assignee_ids = '[]'");
  else if (args.assignee_id !== undefined) add("? IN (SELECT value FROM json_each(w.assignee_ids))", args.assignee_id);
  if (args.label_id !== undefined) add("? IN (SELECT value FROM json_each(w.label_ids))", args.label_id);
  if (args.module_id !== undefined) add("? IN (SELECT value FROM json_each(w.module_ids))", args.module_id);
  if (args.kind !== undefined) add(`${KIND} = ?`, args.kind);
  if (args.epic_id !== undefined)
    add("? IN (SELECT value FROM json_each(a.epic_ids))", findItem(actor, args.epic_id, args.project_id).row.id);
  if (args.updated_since !== undefined) {
    const since = Date.parse(String(args.updated_since));
    if (Number.isNaN(since)) throw new Rejection(400, "invalid_updated_since");
    add("w.updated_at >= ?", Math.floor(since / 1000));
  }
  if (args.search !== undefined) {
    const search = String(args.search).trim().toLowerCase();
    add(
      "(instr(lower(w.name), ?) > 0 OR instr(lower(w.description_html), ?) > 0 OR lower(p.identifier || '-' || w.sequence_id) = ?)",
      search,
      search,
      search
    );
  }
  // canSeeWorkItem as SQL, so that only one page of rows, with their descriptions, is read into memory.
  const full = [...roles].filter(([, pr]) => canSeeWorkItem(pr, false, false)).map(([id]) => id);
  add(
    "(w.project_id IN (SELECT value FROM json_each(?)) OR p.guest_view_all_features = 1 OR w.created_by = ?)",
    JSON.stringify(full),
    actorId
  );
  const { start, limit } = pageWindow(args);
  const rows = sql
    .exec(
      `${ITEM_SELECT} WHERE ${where.join(" AND ")} ORDER BY w.updated_at DESC, w.id LIMIT ? OFFSET ?`,
      ...bindings,
      limit + 1,
      start
    )
    .toArray();
  return {
    items: rows.slice(0, limit).map((row) => itemView(actor, row, roles.get(String(row.project_id))!)),
    ...(rows.length > limit ? { next_cursor: String(start + limit) } : {}),
  };
};

/** A work item by id, by key ("WEB-42"), or by number within `projectRef`; only if the person can see it. */
const findItem = (actor: TMcpActor, ref: unknown, projectRef: unknown) => {
  const text = String(ref);
  const key = /^([a-z][a-z0-9]*)-(\d+)$/i.exec(text);
  const number = /^\d+$/.test(text);
  if (number && projectRef === undefined) throw new Rejection(400, "project_id_required_with_number");
  const one = (condition: string, ...bindings: unknown[]) =>
    actor.sql.exec(`${ITEM_SELECT} WHERE ${condition}`, ...bindings).toArray()[0];
  const row =
    one("w.id = ?", text) ??
    (key
      ? one("p.identifier = ? AND w.sequence_id = ?", key[1]!.toUpperCase(), Number(key[2]))
      : number
        ? one("w.project_id = ? AND w.sequence_id = ?", openProject(actor, projectRef).project.id, Number(text))
        : undefined);
  const pr = row ? itemRole(actor, row) : null;
  if (!row || !seesItem(actor, row, pr)) throw new Rejection(404, "work_item_not_found");
  return { row, pr };
};

/** One work item. `brief` leaves out the description and what hangs off it. */
const workItem = (actor: TMcpActor, args: TArgs) => {
  const { row, pr } = findItem(actor, args.id, args.project_id);
  const view = itemView(actor, row, pr);
  if (args.brief === true) return view;
  const { sql } = actor;
  const id = String(row.id);
  const list = (query: string, ...bindings: unknown[]) => sql.exec(query, ...bindings).toArray();
  const others = (query: string, ...bindings: unknown[]) => list(query, ...bindings).filter((r) => seesItem(actor, r));
  const related = (mine: string, other: string, flipped: boolean) =>
    others(
      `SELECT r.id AS relation_id, r.relation_type, w.* FROM work_item_relations r
       JOIN (${ITEM_SELECT}) w ON w.id = r.${other} WHERE r.${mine} = ?`,
      id
    ).map((r) => ({
      relation_id: r.relation_id,
      type: flipped && r.relation_type === "blocked_by" ? "blocking" : r.relation_type,
      work_item: brief(r),
    }));
  const intake = list("SELECT status, snoozed_till FROM intake_items WHERE work_item_id = ?", id)[0];
  const extras: Record<string, unknown[]> = {
    sub_items: others(`${ITEM_SELECT} WHERE w.parent_id = ? ORDER BY w.sort_order`, id).map(brief),
    epic_items:
      row.kind === "epic" && canSeePlanningTools(pr)
        ? others(`${ITEM_SELECT} WHERE ? IN (SELECT value FROM json_each(a.epic_ids))`, id).map(brief)
        : [],
    relations: [...related("work_item_id", "related_id", false), ...related("related_id", "work_item_id", true)],
    links: list("SELECT id, title, url FROM work_item_links WHERE work_item_id = ?", id),
    attachments: list("SELECT id, name, size, content_type FROM work_item_attachments WHERE work_item_id = ?", id),
    checklist: list("SELECT id, text, done FROM checklist_items WHERE work_item_id = ? ORDER BY sort_order", id).map(
      (check) => Object.assign(check, { done: check.done === 1 })
    ),
  };
  return {
    ...view,
    ...pick(row, ["description_html"]),
    ...Object.fromEntries(Object.entries(extras).filter(([, value]) => value.length > 0)),
    comment_count: Number(list("SELECT count(*) AS n FROM comments WHERE work_item_id = ?", id)[0]?.n),
    ...(intake ? { intake_status: INTAKE_NAMES[Number(intake.status)] } : {}),
  };
};

// Intake (triage)

/** intake_items.status, named as in the app. */
export const INTAKE_STATUS = { pending: -2, declined: -1, snoozed: 0, accepted: 1, duplicate: 2 } as const;
const INTAKE_NAMES = Object.fromEntries(Object.entries(INTAKE_STATUS).map(([name, value]) => [value, name]));

const intakeView = (actor: TMcpActor, row: TRow, pr: TRole | null) => ({
  status: INTAKE_NAMES[Number(row.intake_status)],
  ...(row.snoozed_till ? { snoozed_till: iso(row.snoozed_till) } : {}),
  ...(row.duplicate_to ? { duplicate_to: row.duplicate_to } : {}),
  source: row.source,
  work_item: itemView(actor, row, pr),
});

const INTAKE_SELECT = `SELECT i.id AS intake_id, i.status AS intake_status, i.snoozed_till, i.duplicate_to, i.source, w.*
  FROM intake_items i JOIN (${ITEM_SELECT}) w ON w.id = i.work_item_id`;

const intakeItems = (actor: TMcpActor, args: TArgs) => {
  const { project, pr } = openProject(actor, args.project_id);
  const status = INTAKE_STATUS[String(args.status ?? "pending") as keyof typeof INTAKE_STATUS];
  const rows = actor.sql
    .exec(
      `${INTAKE_SELECT} WHERE i.project_id = ? AND i.status = ? ORDER BY w.created_at DESC, w.id`,
      project.id,
      status
    )
    .toArray()
    .filter((row) => seesItem(actor, row, pr));
  const page = paged(rows, args);
  return { ...page, items: page.items.map((row) => intakeView(actor, row, pr)) };
};

const intakeItem = (actor: TMcpActor, args: TArgs) => {
  const { row, pr } = findItem(actor, args.id, args.project_id);
  const intake = actor.sql.exec(`${INTAKE_SELECT} WHERE i.work_item_id = ?`, row.id).toArray()[0];
  if (!intake) throw new Rejection(404, "intake_item_not_found");
  return { id: intake.intake_id, ...intakeView(actor, intake, pr) };
};

// Docs

const pageView = (actor: TMcpActor, page: TRow) =>
  pick(
    {
      ...page,
      visibility: page.access === 0 ? "public" : "private",
      locked: page.is_locked === 1 || null,
      archived: page.archived_at === null ? null : true,
      url: page.project_id
        ? `${actor.base}/projects/${String(page.project_id)}/pages/${String(page.id)}/`
        : `${actor.base}/docs/pages/${String(page.id)}/`,
    },
    ["id", "name", "url", "project_id", "parent_id", "visibility", "locked", "archived", "owned_by", "updated_at"]
  );

const pages = (actor: TMcpActor, args: TArgs) => {
  const { sql, actorId } = actor;
  const project = args.project_id === undefined ? null : openProject(actor, args.project_id).project;
  const search = args.search === undefined ? "" : String(args.search).trim().toLowerCase();
  const rows = sql
    .exec(
      `SELECT id, name, project_id, parent_id, access, shared_with, is_locked, archived_at, owned_by, updated_at
       FROM pages WHERE archived_at IS NULL AND (? IS NULL OR project_id = ?)
       AND (? = '' OR instr(lower(name), ?) > 0 OR instr(lower(description_html), ?) > 0) ORDER BY updated_at DESC, id`,
      project?.id ?? null,
      project?.id ?? null,
      search,
      search,
      search
    )
    .toArray()
    .filter((page) => canSeePage(sql, actorId, page));
  const page = paged(rows, args);
  return { ...page, items: page.items.map((row) => pageView(actor, row)) };
};

const page = (actor: TMcpActor, args: TArgs) => {
  const access = pageAccess(actor.sql, actor.actorId, String(args.id));
  if (!access) throw new Rejection(404, "page_not_found");
  return {
    ...pageView(actor, access.page),
    can_edit: access.canEdit,
    content_html: String(access.page.description_html ?? ""),
  };
};

// Goals

const goalView = (actor: TMcpActor, goal: TRow): TRow => ({
  ...pick({ ...goal, work_item_ids: JSON.parse(String(goal.work_item_ids)) }, [
    "id",
    "project_id",
    "title",
    "description",
    "status",
    "target_date",
    "work_item_ids",
    "created_by",
    "updated_at",
  ]),
  key_results: actor.sql
    .exec(
      "SELECT id, name, unit, start_value, target_value, current_value FROM goal_metrics WHERE goal_id = ? ORDER BY created_at",
      goal.id
    )
    .toArray(),
});

const goals = (actor: TMcpActor, args: TArgs) => {
  const { project } = planningProject(actor, args.project_id);
  const rows = actor.sql.exec("SELECT * FROM goals WHERE project_id = ? ORDER BY created_at", project.id).toArray();
  const result = paged(rows, args);
  return { ...result, items: result.items.map((goal) => goalView(actor, goal)) };
};

/** What is needed to change a work item's agile details: its current version, if it has any yet. */
const agileVersion = (actor: TMcpActor, args: TArgs) => {
  const { row: item, pr } = findItem(actor, args.id, undefined);
  if (!canSeePlanningTools(pr)) throw new Rejection(403, "member_required");
  const row = rowOf(actor.sql, "agile_item", String(item.id));
  return { exists: row !== undefined, version: Number(row?.version ?? 0) };
};

const QUERIES = { workItems, workItem, intakeItems, intakeItem, pages, page, goals, agileVersion };
export type TMcpQuery = keyof typeof QUERIES;

/** Runs one read for a member of the workspace; refusals come back as results, as they cross RPC. */
export const mcpRead = (actor: TMcpActor, query: TMcpQuery, args: TArgs): TResult<TRow> => {
  if (actor.wsRole === null) return fail(403, "not_a_member");
  try {
    return ok(QUERIES[query](actor, args));
  } catch (error) {
    if (error instanceof Rejection) return fail(error.status, error.code);
    throw error;
  }
};
