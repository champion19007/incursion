/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Goals, key results and ideas on the edge backend (phase 4), answering the fork's endpoints
// (Django: app/views/planning.py, goal_metric.py) from the synced copy. Guests' copies hold none
// of these; the server checks every write.

import type { TRow } from "@plane/edge-sync";
import { one, route, rows, write, writeExplained } from "./router";
import { bodyOf, scope, type TScope } from "./routes";
import { EdgeHttpError } from "./session";

const P = "/api/workspaces/:slug/projects/:projectId";
const ADMIN = 20;
const MEMBER = 15;

const MESSAGES = {
  codes: {
    member_required: "You must be an active workspace and project member to use this feature.",
    not_a_project_member: "You must be an active workspace and project member to use this feature.",
    admin_or_creator_required: "Only the creator or a project administrator can change this item.",
    goal_archived: "Restore the goal before changing its key results.",
    too_many_key_results: "A goal can have up to 20 key results.",
  },
  fields: {
    title: "Enter a title of up to 255 characters.",
    description: "Ensure this field has no more than 10000 characters.",
    status: "Choose a valid status.",
    target_date: "Enter a valid date.",
    work_item_ids: "Choose active work items from this project.",
    goal_id: "Choose a goal from this project.",
    name: "Enter a name of up to 255 characters.",
    unit: "Ensure this field has no more than 40 characters.",
    start_value: "Enter a number up to 1000000000000 with at most 4 decimal places.",
    target_value: "The target must differ from the starting value, with at most 4 decimal places.",
    current_value: "Enter a number up to 1000000000000 with at most 4 decimal places.",
  },
};

const save = (...args: Parameters<typeof write>) => writeExplained(MESSAGES, ...args);

/** planning.py get_context: project admins and members only. */
const roleFor = async (s: TScope, projectId: string) => {
  const membership = await one(
    s.copy,
    "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    s.me.id
  );
  const role = Number(membership?.role ?? 0);
  if (role < MEMBER) throw new EdgeHttpError(403, { detail: MESSAGES.codes.member_required });
  return role;
};

const iso = (seconds: unknown) => new Date(Number(seconds) * 1000).toISOString();

const ids = (value: unknown): string[] => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

/** The work items goals and ideas link to, as Django's PlanningWorkItemSerializer shows them. */
const workItemsById = async (s: TScope, projectId: string) => {
  const found = await rows(
    s.copy,
    `SELECT w.id, w.name, w.sequence_id, p.identifier, st.state_group FROM work_items w
     JOIN projects p ON p.id = w.project_id LEFT JOIN states st ON st.id = w.state_id
     WHERE w.project_id = ? ORDER BY w.created_at DESC, w.id`,
    projectId
  );
  return new Map(
    found.map((row) => [
      String(row.id),
      {
        id: String(row.id),
        name: String(row.name),
        identifier: `${String(row.identifier)}-${String(row.sequence_id)}`,
        completed: row.state_group === "completed",
      },
    ])
  );
};

type TItems = Awaited<ReturnType<typeof workItemsById>>;

const canEdit = (row: TRow, s: TScope, role: number) => role >= ADMIN || row.created_by === s.me.id;

const toGoal = (row: TRow, s: TScope, role: number, items: TItems) => ({
  id: String(row.id),
  title: String(row.title),
  description: String(row.description ?? ""),
  status: String(row.status),
  target_date: (row.target_date as string | null) ?? null,
  work_items: ids(row.work_item_ids).flatMap((id) => {
    const item = items.get(id);
    return item ? [item] : [];
  }),
  can_edit: canEdit(row, s, role),
  created_by_id: String(row.created_by),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
});

const toIdea = (row: TRow, s: TScope, role: number, items: TItems) => ({
  id: String(row.id),
  title: String(row.title),
  description: String(row.description ?? ""),
  status: String(row.status),
  goal_id: (row.goal_id as string | null) ?? null,
  work_item: typeof row.work_item_id === "string" ? (items.get(row.work_item_id) ?? null) : null,
  can_edit: canEdit(row, s, role),
  created_by_id: String(row.created_by),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
});

/** Django's metric progress: how far the current value is from start to target, 0-100. */
export const progressPercent = (start: string, target: string, current: string) => {
  const progress = ((Number(current) - Number(start)) * 100) / (Number(target) - Number(start));
  return Math.round(Math.max(0, Math.min(100, progress)) * 100) / 100;
};

const toMetric = (row: TRow) => ({
  id: String(row.id),
  name: String(row.name),
  unit: String(row.unit ?? ""),
  start_value: String(row.start_value),
  target_value: String(row.target_value),
  current_value: String(row.current_value),
  progress_percent: progressPercent(String(row.start_value), String(row.target_value), String(row.current_value)),
  updated_at: iso(row.updated_at),
});

/** PlanningFilters: page (from 1), page_size (1-200, default 50) and a title search. */
const page = <T>(list: T[], params: Record<string, string | undefined>) => {
  const number = Number(params.page ?? 1);
  const size = Number(params.page_size ?? 50);
  if (!Number.isInteger(number) || number < 1) throw new EdgeHttpError(400, { page: ["Enter a valid page."] });
  if (!Number.isInteger(size) || size < 1 || size > 200) {
    throw new EdgeHttpError(400, { page_size: ["Choose a page size from 1 to 200."] });
  }
  const offset = (number - 1) * size;
  return {
    results: list.slice(offset, offset + size),
    count: list.length,
    next_page: offset + size < list.length ? number + 1 : null,
  };
};

const matches = (text: unknown, search: string | undefined) =>
  !search || String(text).toLocaleLowerCase().includes(search.toLocaleLowerCase());

const listOf = async (s: TScope, table: "goals" | "ideas", projectId: string, search: string | undefined) =>
  (await rows(s.copy, `SELECT * FROM ${table} WHERE project_id = ? ORDER BY created_at DESC, id`, projectId)).filter(
    (row) => matches(row.title, search)
  );

const rowOf = async (s: TScope, table: "goals" | "ideas", projectId: string, id: string) => {
  const row = await one(s.copy, `SELECT * FROM ${table} WHERE id = ? AND project_id = ?`, id, projectId);
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  return row;
};

/** The fields a goal or idea form sends that edge stores, in the sync engine's names. */
const goalFields = (body: unknown) => {
  const input = bodyOf(body);
  const fields: Record<string, unknown> = {};
  for (const key of ["title", "description", "status", "target_date"]) if (key in input) fields[key] = input[key];
  if ("issue_ids" in input) fields.work_item_ids = input.issue_ids;
  return fields;
};

const ideaFields = (body: unknown) => {
  const input = bodyOf(body);
  const fields: Record<string, unknown> = {};
  for (const key of ["title", "description", "status", "goal_id"]) if (key in input) fields[key] = input[key];
  return fields;
};

const answer = async (s: TScope, projectId: string, table: "goals" | "ideas", id: string, role: number) => {
  const row = await rowOf(s, table, projectId, id);
  const items = await workItemsById(s, projectId);
  return table === "goals" ? toGoal(row, s, role, items) : toIdea(row, s, role, items);
};

for (const [path, table, entity, fieldsOf] of [
  ["goals", "goals", "goal", goalFields],
  ["ideas", "ideas", "idea", ideaFields],
] as const) {
  route("GET", `${P}/${path}`, async (request, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const role = await roleFor(s, projectId!);
    const items = await workItemsById(s, projectId!);
    const list = await listOf(s, table, projectId!, request.params.search);
    const result = page(list, request.params);
    return {
      ...result,
      results: result.results.map((row) =>
        table === "goals" ? toGoal(row, s, role, items) : toIdea(row, s, role, items)
      ),
    };
  });

  route("POST", `${P}/${path}`, async (request, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const role = await roleFor(s, projectId!);
    const id = context.newId();
    await save(context, s.copy, entity, "create", id, { ...fieldsOf(request.body), project_id: projectId });
    return answer(s, projectId!, table, id, role);
  });

  route("PATCH", `${P}/${path}/:id`, async (request, context, { slug, projectId, id }) => {
    const s = await scope(context, slug!);
    const role = await roleFor(s, projectId!);
    const row = await rowOf(s, table, projectId!, id!);
    if (!canEdit(row, s, role)) throw new EdgeHttpError(403, { detail: MESSAGES.codes.admin_or_creator_required });
    const fields = fieldsOf(request.body);
    if (Object.keys(fields).length > 0) await save(context, s.copy, entity, "update", id!, fields);
    return answer(s, projectId!, table, id!, role);
  });

  route("DELETE", `${P}/${path}/:id`, async (_r, context, { slug, projectId, id }) => {
    const s = await scope(context, slug!);
    const role = await roleFor(s, projectId!);
    const row = await rowOf(s, table, projectId!, id!);
    if (!canEdit(row, s, role)) throw new EdgeHttpError(403, { detail: MESSAGES.codes.admin_or_creator_required });
    await save(context, s.copy, entity, "delete", id!);
    return null;
  });
}

/**
 * Turns an idea into a work item: the item takes the idea's title and description, and the idea
 * is accepted and linked to it. The server adds the item to the idea's goal.
 */
route("POST", `${P}/ideas/:id/convert`, async (_r, context, { slug, projectId, id }) => {
  const s = await scope(context, slug!);
  const role = await roleFor(s, projectId!);
  const idea = await rowOf(s, "ideas", projectId!, id!);
  if (!canEdit(idea, s, role)) throw new EdgeHttpError(403, { detail: MESSAGES.codes.admin_or_creator_required });
  if (typeof idea.work_item_id === "string") return answer(s, projectId!, "ideas", id!, role);
  const itemId = context.newId();
  const escaped = String(idea.description ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;")
    .replaceAll("\n", "<br>");
  await save(context, s.copy, "work_item", "create", itemId, {
    project_id: projectId,
    name: String(idea.title),
    description_html: `<p>${escaped}</p>`,
  });
  await save(context, s.copy, "idea", "update", id!, { work_item_id: itemId, status: "accepted" });
  return answer(s, projectId!, "ideas", id!, role);
});

/** Work items to link to a goal: newest first, by name or number. */
route("GET", `${P}/planning/work-items`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await roleFor(s, projectId!);
  const search = request.params.search ?? "";
  const items = [...(await workItemsById(s, projectId!)).values()].filter(
    (item) => matches(item.name, search) || (/^\d+$/.test(search) && item.identifier.endsWith(`-${search}`))
  );
  const { results, count } = page(items, request.params);
  return { results, count };
});

// ---------------------------------------------------------------- key results

const goalFor = async (s: TScope, projectId: string, goalId: string) => rowOf(s, "goals", projectId, goalId);

const metricFields = (body: unknown) => {
  const input = bodyOf(body);
  const fields: Record<string, unknown> = {};
  for (const key of ["name", "unit", "start_value", "target_value", "current_value"]) {
    if (key in input) fields[key] = input[key];
  }
  return fields;
};

const metricRow = async (s: TScope, goalId: string, metricId: string) => {
  const row = await one(s.copy, "SELECT * FROM goal_metrics WHERE id = ? AND goal_id = ?", metricId, goalId);
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  return row;
};

route("GET", `${P}/goals/:goalId/metrics`, async (_r, context, { slug, projectId, goalId }) => {
  const s = await scope(context, slug!);
  await roleFor(s, projectId!);
  await goalFor(s, projectId!, goalId!);
  const found = await rows(s.copy, "SELECT * FROM goal_metrics WHERE goal_id = ? ORDER BY created_at, id", goalId);
  return found.map(toMetric);
});

route("POST", `${P}/goals/:goalId/metrics`, async (request, context, { slug, projectId, goalId }) => {
  const s = await scope(context, slug!);
  await roleFor(s, projectId!);
  await goalFor(s, projectId!, goalId!);
  const id = context.newId();
  await save(context, s.copy, "goal_metric", "create", id, { ...metricFields(request.body), goal_id: goalId });
  return toMetric(await metricRow(s, goalId!, id));
});

route("PATCH", `${P}/goals/:goalId/metrics/:id`, async (request, context, { slug, projectId, goalId, id }) => {
  const s = await scope(context, slug!);
  await roleFor(s, projectId!);
  await goalFor(s, projectId!, goalId!);
  await metricRow(s, goalId!, id!);
  const fields = metricFields(request.body);
  if (Object.keys(fields).length > 0) await save(context, s.copy, "goal_metric", "update", id!, fields);
  return toMetric(await metricRow(s, goalId!, id!));
});

route("DELETE", `${P}/goals/:goalId/metrics/:id`, async (_r, context, { slug, projectId, goalId, id }) => {
  const s = await scope(context, slug!);
  await roleFor(s, projectId!);
  await goalFor(s, projectId!, goalId!);
  await metricRow(s, goalId!, id!);
  await save(context, s.copy, "goal_metric", "delete", id!);
  return null;
});
