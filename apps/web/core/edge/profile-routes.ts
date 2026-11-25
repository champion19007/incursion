/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// "Your work" (a person's profile in a workspace) and the home screen's widget settings on the
// edge backend, answered from the synced copy in the shapes Plane's server returns
// (apps/api/plane/app/views/workspace/user.py, workspace/home.py). Counts cover what the viewer's
// copy holds, which is what they may see.

import type { TRow } from "@plane/edge-sync";
import { route, rows } from "./router";
import { queryWorkItems } from "./issue-query";
import { csvCell } from "./personal-routes";
import { EdgeHttpError } from "./session";
import { OUT_OF_INTAKE, scope, toActivity, toItem, WORK_ITEM_SELECT } from "./routes";

const PER_PAGE = 50;

const assignedTo = (item: TRow, userId: string) => {
  try {
    return (JSON.parse(String(item.assignee_ids ?? "[]")) as string[]).includes(userId);
  } catch {
    return false;
  }
};

const isDone = (group: unknown) => group === "completed" || group === "cancelled";

/** Counts per value of a field, as [{ [key]: value, [countKey]: n }]. */
const tally = (key: string, countKey: string, values: TRow[], field: string) =>
  Object.entries(
    values.reduce<Record<string, number>>((counts, item) => {
      const value = String(item[field]);
      counts[value] = (counts[value] ?? 0) + 1;
      return counts;
    }, {})
  ).map(([value, count]) => ({ [key]: value, [countKey]: count }));

/** Overview cards and charts: what the person created, is assigned, finished and follows. */
route("GET", "/api/workspaces/:slug/user-stats/:userId", async (_request, context, params) => {
  const s = await scope(context, params.slug!);
  const userId = params.userId!;
  const items = await rows(
    s.copy,
    `SELECT w.created_by, w.assignee_ids, w.priority, st.state_group FROM work_items w
     JOIN states st ON st.id = w.state_id WHERE w.archived_at IS NULL AND ${OUT_OF_INTAKE}`
  );
  const assigned = items.filter((item) => assignedTo(item, userId));
  const subscribed = await rows(
    s.copy,
    "SELECT count(*) AS n FROM work_item_subscriptions WHERE user_id = ? AND subscribed = 1",
    userId
  );
  return {
    created_issues: items.filter((item) => item.created_by === userId).length,
    assigned_issues: assigned.length,
    completed_issues: assigned.filter((item) => item.state_group === "completed").length,
    pending_issues: assigned.filter((item) => !isDone(item.state_group)).length,
    subscribed_issues: Number(subscribed[0]?.n ?? 0),
    state_distribution: tally("state_group", "state_count", assigned, "state_group"),
    priority_distribution: tally("priority", "priority_count", assigned, "priority"),
  };
});

/** The side panel: who the person is, and their work in each project they belong to. */
route("GET", "/api/workspaces/:slug/user-profile/:userId", async (_request, context, params) => {
  const s = await scope(context, params.slug!);
  const userId = params.userId!;
  const member = (await context.api.members(params.slug!).catch(() => [])).find((m) => m.userId === userId);
  const projects = await rows(
    s.copy,
    `SELECT p.id FROM projects p JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
     WHERE p.archived_at IS NULL ORDER BY p.id`,
    userId
  );
  const items = await rows(
    s.copy,
    `SELECT w.project_id, w.created_by, w.assignee_ids, st.state_group FROM work_items w
     JOIN states st ON st.id = w.state_id WHERE w.archived_at IS NULL AND ${OUT_OF_INTAKE}`
  );
  return {
    project_data: projects.map((project) => {
      const inProject = items.filter((item) => item.project_id === project.id);
      const assigned = inProject.filter((item) => assignedTo(item, userId));
      return {
        id: String(project.id),
        created_issues: inProject.filter((item) => item.created_by === userId).length,
        assigned_issues: assigned.length,
        completed_issues: assigned.filter((item) => item.state_group === "completed").length,
        pending_issues: assigned.filter((item) => !isDone(item.state_group)).length,
      };
    }),
    user_data: {
      display_name: member?.displayName ?? "",
      first_name: member?.displayName ?? "",
      last_name: "",
      avatar_url: "",
      cover_image_url: null,
      // The member list carries no join date or time zone on edge.
      date_joined: null,
      user_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  };
});

/** The person's recent changes to work items, newest first, a page at a time. */
route("GET", "/api/workspaces/:slug/user-activity/:userId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const members = await context.api.members(params.slug!).catch(() => []);
  const page = Math.max(0, Number(String(request.params.cursor ?? "").split(":")[1] ?? 0) || 0);
  const all = await rows(
    s.copy,
    `SELECT a.*, w.name AS item_name, w.sequence_id, p.identifier, p.name AS project_name
     FROM work_item_activities a JOIN work_items w ON w.id = a.work_item_id JOIN projects p ON p.id = a.project_id
     WHERE a.actor_id = ? ORDER BY a.created_at DESC, a.id DESC`,
    params.userId!
  );
  const results = all.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((row) => toActivity(s, row, members));
  const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
  return {
    count: results.length,
    extra_stats: null,
    next_cursor: `${PER_PAGE}:${page + 1}:0`,
    next_page_results: page + 1 < pages,
    prev_cursor: `${PER_PAGE}:${Math.max(0, page - 1)}:0`,
    prev_page_results: page > 0,
    results,
    total_pages: pages,
    total_results: all.length,
  };
});

/**
 * Profile > Activity > Download: the person's changes on one day (UTC, as Plane's server does) as
 * CSV text, which the page saves as a file. Cells that a spreadsheet would run are neutralised.
 */
route("POST", "/api/workspaces/:slug/user-activity/:userId/export", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const date = String((request.body as { date?: unknown } | undefined)?.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new EdgeHttpError(400, { error: "Choose a date." });
  const start = Date.parse(`${date}T00:00:00Z`) / 1000;
  const found = await rows(
    s.copy,
    `SELECT a.verb, a.field, a.old_value, a.new_value, a.created_at, w.name AS item_name, w.sequence_id,
       p.identifier, p.name AS project_name
     FROM work_item_activities a JOIN work_items w ON w.id = a.work_item_id JOIN projects p ON p.id = a.project_id
     WHERE a.actor_id = ? AND a.created_at >= ? AND a.created_at < ? ORDER BY a.created_at, a.id`,
    params.userId!,
    start,
    start + 24 * 60 * 60
  );
  const header = ["Project", "Work item", "Title", "Action", "Field", "Old value", "New value", "Time (UTC)"];
  const lines = found.map((row) => [
    row.project_name,
    `${String(row.identifier)}-${String(row.sequence_id)}`,
    row.item_name,
    row.verb,
    row.field ?? "",
    row.old_value,
    row.new_value,
    new Date(Number(row.created_at) * 1000).toISOString(),
  ]);
  return [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\r\n");
});

/** The Assigned, Created and Subscribed tabs: the person's work items, filtered like any list. */
route("GET", "/api/workspaces/:slug/user-issues/:userId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const { assignees, created_by: createdBy, subscriber, voter, ...listParams } = request.params;
  let query = `${WORK_ITEM_SELECT} WHERE w.archived_at IS NULL AND ${OUT_OF_INTAKE}`;
  const bindings: string[] = [];
  if (assignees) {
    query += " AND EXISTS (SELECT 1 FROM json_each(w.assignee_ids) WHERE value = ?)";
    bindings.push(assignees);
  }
  if (createdBy) {
    query += " AND w.created_by = ?";
    bindings.push(createdBy);
  }
  if (subscriber) {
    query += " AND w.id IN (SELECT work_item_id FROM work_item_subscriptions WHERE user_id = ? AND subscribed = 1)";
    bindings.push(subscriber);
  }
  // The Voted tab (Taiga's "voted"): work items the person voted for.
  if (voter) {
    query += " AND w.id IN (SELECT work_item_id FROM votes WHERE user_id = ?)";
    bindings.push(voter);
  }
  return queryWorkItems((await rows(s.copy, query, ...bindings)).map(toItem), listParams);
});

// ---------------------------------------------------------------- home widgets

/** The widgets this build has, in their default order (higher sort_order shows first). */
const WIDGETS = [
  { key: "quick_links", name: "Quick links", sort_order: 2000 },
  { key: "recents", name: "Recents", sort_order: 1000 },
  { key: "my_stickies", name: "Your stickies", sort_order: 500 },
] as const;

type TWidget = { key: string; name: string; is_enabled: boolean; sort_order: number };

// A display preference, so it is kept per browser rather than synced.
const storageKey = (slug: string) => `qwertyqas:home-widgets:${slug}`;

const readWidgets = (slug: string): TWidget[] => {
  let saved: Record<string, Partial<TWidget>> = {};
  try {
    saved = JSON.parse(globalThis.localStorage?.getItem(storageKey(slug)) ?? "{}") as typeof saved;
  } catch {
    saved = {};
  }
  return WIDGETS.map((widget) => ({
    key: widget.key,
    name: widget.name,
    is_enabled: saved[widget.key]?.is_enabled ?? true,
    sort_order: saved[widget.key]?.sort_order ?? widget.sort_order,
  }));
};

route("GET", "/api/workspaces/:slug/home-preferences", (_request, _context, params) => readWidgets(params.slug!));

route("PATCH", "/api/workspaces/:slug/home-preferences/:key", (request, _context, params) => {
  const widgets = readWidgets(params.slug!);
  const widget = widgets.find((w) => w.key === params.key);
  if (!widget) return null;
  const body = (request.body ?? {}) as Partial<TWidget>;
  if (typeof body.is_enabled === "boolean") widget.is_enabled = body.is_enabled;
  if (typeof body.sort_order === "number") widget.sort_order = body.sort_order;
  try {
    globalThis.localStorage?.setItem(
      storageKey(params.slug!),
      JSON.stringify(
        Object.fromEntries(widgets.map((w) => [w.key, { is_enabled: w.is_enabled, sort_order: w.sort_order }]))
      )
    );
  } catch {
    // Storage blocked: the change holds until the page reloads.
  }
  return widget;
});
