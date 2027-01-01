/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The Analytics screen on the edge backend, answered from the synced copy in the shapes it reads.

import type { TRow } from "@incursion/edge-sync";
import { route, rows, type TEdgeContext, type TEdgeRequest } from "./router";
import { OUT_OF_INTAKE } from "./work-item-routes";
import { scope, type TScope } from "./scope";
import { EdgeHttpError, type TEdgeMember } from "./session";

const ROLE = { ADMIN: 20, MEMBER: 15, GUEST: 5 } as const;
const DAY = 86_400;

type TRange = { from: number; to: number } | null;

/** the date filters, in seconds: yesterday, or the last 7, 30 or 90 days up to today. */
export const rangeOf = (filter: string | undefined, now = new Date()): TRange => {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000;
  if (filter === "yesterday") return { from: today - DAY, to: today - 1 };
  const back = ({ last_7_days: 7, last_30_days: 30, last_3_months: 90 } as Record<string, number>)[filter ?? ""];
  return back === undefined ? null : { from: today - back * DAY, to: today + DAY - 1 };
};

const within = (range: TRange) => (row: TRow) =>
  !range || (Number(row.created_at) >= range.from && Number(row.created_at) <= range.to);

const day = (seconds: unknown) => new Date(Number(seconds) * 1000).toISOString().slice(0, 10);

const idList = (value: unknown): string[] => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

type TData = {
  s: TScope;
  projectIds: string[];
  projects: TRow[];
  /** Work items in those projects: not archived, not waiting in intake. */
  items: TRow[];
  members: TEdgeMember[];
};

/** What the person may analyse: their projects (or the ones asked for), not archived. */
const load = async (
  context: TEdgeContext,
  request: TEdgeRequest,
  params: Record<string, string | undefined>
): Promise<TData> => {
  const s = await scope(context, params.slug!);
  if (s.workspace.role < ROLE.MEMBER) throw new EdgeHttpError(403, { error: "permission_denied" });
  const wanted = (params.projectId ?? request.params.project_ids)?.split(",").filter(Boolean);
  const mine = await rows(
    s.copy,
    `SELECT p.* FROM projects p JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
     WHERE p.archived_at IS NULL ORDER BY p.id`,
    s.me.id
  );
  const projects = wanted ? mine.filter((p) => wanted.includes(String(p.id))) : mine;
  const projectIds = projects.map((p) => String(p.id));
  const items = await rows(
    s.copy,
    `SELECT w.*, s.state_group AS state_group, s.name AS state_name FROM work_items w
     LEFT JOIN states s ON s.id = w.state_id
     WHERE w.project_id IN (SELECT value FROM json_each(?)) AND w.archived_at IS NULL AND ${OUT_OF_INTAKE}`,
    JSON.stringify(projectIds)
  );
  // Opened from a cycle or module, it counts that one's work items only.
  const { cycle_id: cycleId, module_id: moduleId } = request.params;
  const chosen = items.filter(
    (item) =>
      (!cycleId || item.cycle_id === cycleId) && (!moduleId || idList(item.module_ids).includes(String(moduleId)))
  );
  const members = await context.api.members(s.workspace.slug).catch(() => [] as TEdgeMember[]);
  return { s, projectIds, projects, items: chosen, members };
};

const inProjects = (d: TData, table: string) =>
  rows(
    d.s.copy,
    `SELECT * FROM ${table} WHERE project_id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(d.projectIds)
  );

const groupCount = (items: TRow[], group: string) => items.filter((item) => item.state_group === group).length;

// Tabs: overview, work items

const tabData = async (d: TData, request: TEdgeRequest) => {
  const range = rangeOf(request.params.date_filter);
  const count = (list: TRow[]) => ({ count: list.filter(within(range)).length });
  if ((request.params.tab ?? "overview") === "work-items") {
    const inRange = d.items.filter(within(range));
    return {
      total_work_items: { count: inRange.length },
      started_work_items: { count: groupCount(inRange, "started") },
      backlog_work_items: { count: groupCount(inRange, "backlog") },
      un_started_work_items: { count: groupCount(inRange, "unstarted") },
      completed_work_items: { count: groupCount(inRange, "completed") },
    };
  }
  // With projects chosen, this counts project memberships; otherwise workspace members.
  // ponytail: workspace members are counted without the date filter (the copy has no join date).
  const roles = request.params.project_ids
    ? (await inProjects(d, "project_members")).filter(within(range)).map((m) => Number(m.role))
    : d.members.map((m) => m.role);
  return {
    total_users: { count: roles.length },
    total_admins: { count: roles.filter((r) => r === ROLE.ADMIN).length },
    total_members: { count: roles.filter((r) => r === ROLE.MEMBER).length },
    total_guests: { count: roles.filter((r) => r === ROLE.GUEST).length },
    total_projects: count(d.projects),
    total_work_items: count(d.items),
    total_cycles: count(await inProjects(d, "cycles")),
    total_intake: count(await inProjects(d, "intake_items")),
  };
};

// Stats: per project, or per person inside one project

const groupCounts = (items: TRow[]) => ({
  cancelled_work_items: groupCount(items, "cancelled"),
  completed_work_items: groupCount(items, "completed"),
  backlog_work_items: groupCount(items, "backlog"),
  un_started_work_items: groupCount(items, "unstarted"),
  started_work_items: groupCount(items, "started"),
});

const projectStats = (d: TData) =>
  d.projects.map((project) => ({
    project_id: String(project.id),
    project__name: String(project.name),
    ...groupCounts(d.items.filter((item) => item.project_id === project.id)),
  }));

/** One row per assignee, most work first, then the work nobody has. Shared work counts for each person. */
const assigneeStats = (d: TData) => {
  const people = new Map(d.members.map((m) => [m.userId, m]));
  const byPerson = new Map<string, TRow[]>();
  for (const item of d.items) {
    const assignees = idList(item.assignee_ids);
    for (const id of assignees.length > 0 ? assignees : [""]) {
      const theirs = byPerson.get(id);
      if (theirs) theirs.push(item);
      else byPerson.set(id, [item]);
    }
  }
  return (
    [...byPerson]
      // oxlint-disable-next-line unicorn/no-array-sort -- toSorted is not in the web target; a fresh copy
      .sort(([a, mine], [b, theirs]) => Number(!a) - Number(!b) || theirs.length - mine.length)
      .map(([id, items]) => {
        const counts = groupCounts(items);
        if (!id) return counts;
        const person = people.get(id);
        return Object.assign(counts, {
          assignee_id: id,
          display_name: person?.displayName ?? "Former member",
          avatar_url: person?.avatarUrl ?? "",
        });
      })
  );
};

// Charts

const projectsChart = async (d: TData, range: TRange) => {
  const count = async (table: string) => (await inProjects(d, table)).filter(within(range)).length;
  const data = {
    work_items: d.items.filter(within(range)).length,
    cycles: await count("cycles"),
    modules: await count("modules"),
    intake: await count("intake_items"),
    // ponytail: no join date for workspace members, so every member counts.
    members: d.members.length,
    pages: await count("pages"),
    views: await count("views"),
  };
  return Object.entries(data).map(([key, value]) => ({
    key,
    name: key.replace("_", " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    count: value,
  }));
};

/** Items created and completed per month, from the first month (or the filter's start) to now. */
const workItemsChart = (d: TData, range: TRange) => {
  const items = d.items.filter(within(range));
  // ponytail: this should start at the workspace's creation month; the copy has no workspace row, so
  // the first project's creation stands in.
  const first = range?.from ?? Math.min(...d.projects.map((p) => Number(p.created_at)), Date.now() / 1000);
  const month = (seconds: number) => `${day(seconds).slice(0, 7)}-01`;
  const created = new Map<string, number>();
  const completed = new Map<string, number>();
  for (const item of items) {
    const key = month(Number(item.created_at));
    created.set(key, (created.get(key) ?? 0) + 1);
    if (item.state_group === "completed") completed.set(key, (completed.get(key) ?? 0) + 1);
  }
  const data = [];
  const last = month(Date.now() / 1000);
  for (let key = month(first); key <= last;) {
    data.push({
      key,
      name: key,
      count: created.get(key) ?? 0,
      completed_issues: completed.get(key) ?? 0,
      created_issues: created.get(key) ?? 0,
    });
    const [y, m] = key.split("-").map(Number) as [number, number];
    key = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  return { data, schema: { completed_issues: "completed_issues", created_issues: "created_issues" } };
};

type TPoint = { key: string | null; name: string | null };

const one = (key: unknown, name: unknown): TPoint[] => [
  {
    key: key === null || key === undefined ? null : String(key),
    name: name === null || name === undefined ? null : String(name),
  },
];

/** For each axis on offer, the values one item falls under (several for labels and the like). */
const axisReader = async (d: TData) => {
  const named = async (table: string, nameColumn = "name") =>
    new Map((await inProjects(d, table)).map((row) => [String(row.id), row[nameColumn]]));
  const [labels, cycles, modules, points] = await Promise.all([
    named("labels"),
    named("cycles"),
    named("modules"),
    inProjects(d, "estimate_points"),
  ]);
  const pointById = new Map(points.map((p) => [String(p.id), p]));
  const people = new Map(d.members.map((m) => [m.userId, m.displayName]));
  const stateChanges = await rows(
    d.s.copy,
    "SELECT work_item_id, max(created_at) AS at FROM work_item_activities WHERE field = 'state' GROUP BY work_item_id"
  );
  const changedAt = new Map(stateChanges.map((row) => [String(row.work_item_id), row.at]));

  const many = (keys: string[], nameOf: (id: string) => unknown): TPoint[] =>
    keys.length === 0 ? one(null, null) : keys.map((id) => one(id, nameOf(id))[0]!);

  const readers: Record<string, (item: TRow) => TPoint[]> = {
    STATES: (item) => one(item.state_id, item.state_name),
    STATE_GROUPS: (item) => one(item.state_group, item.state_group),
    LABELS: (item) => many(idList(item.label_ids), (id) => labels.get(id)),
    ASSIGNEES: (item) => many(idList(item.assignee_ids), (id) => people.get(id)),
    ESTIMATE_POINTS: (item) => {
      const point = item.estimate_point ? pointById.get(String(item.estimate_point)) : undefined;
      return one(point?.key, point?.value);
    },
    CYCLES: (item) => one(item.cycle_id, item.cycle_id ? cycles.get(String(item.cycle_id)) : null),
    MODULES: (item) => many(idList(item.module_ids), (id) => modules.get(id)),
    PRIORITY: (item) => one(item.priority, item.priority),
    START_DATE: (item) => one(item.start_date, item.start_date),
    TARGET_DATE: (item) => one(item.target_date, item.target_date),
    CREATED_AT: (item) => one(day(item.created_at), day(item.created_at)),
    COMPLETED_AT: (item) => {
      if (item.state_group !== "completed") return one(null, null);
      const at = day(changedAt.get(String(item.id)) ?? item.updated_at);
      return one(at, at);
    },
    CREATED_BY: (item) => one(item.created_by, people.get(String(item.created_by))),
  };
  return readers;
};

const customChart = async (d: TData, range: TRange, xAxis: string, groupBy: string | undefined) => {
  const readers = await axisReader(d);
  const readX = readers[xAxis];
  const readGroup = groupBy ? readers[groupBy] : undefined;
  if (!readX) throw new EdgeHttpError(400, { error: `Invalid x_axis field: ${xAxis}` });
  if (groupBy && !readGroup) throw new EdgeHttpError(400, { error: `Invalid group_by field: ${groupBy}` });
  const items = d.items.filter(within(range));

  if (!readGroup) {
    const buckets = new Map<string | null, { name: string | null; ids: Set<string> }>();
    for (const item of items) {
      for (const point of readX(item)) {
        const bucket = buckets.get(point.key) ?? { name: point.name, ids: new Set<string>() };
        bucket.ids.add(String(item.id));
        buckets.set(point.key, bucket);
      }
    }
    // Ordered by key, with "no value" last.
    // oxlint-disable-next-line unicorn/no-array-sort -- toSorted is not in the web target; a fresh copy
    const keys = [...buckets.keys()].sort((a, b) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)));
    const data = keys.map((key) => ({
      key: key ?? "None",
      name: buckets.get(key)!.name ?? "None",
      count: buckets.get(key)!.ids.size,
    }));
    return { data, schema: {} };
  }

  const pairs = new Map<string, { x: TPoint; group: TPoint; ids: Set<string> }>();
  for (const item of items) {
    for (const x of readX(item)) {
      for (const group of readGroup(item)) {
        const id = JSON.stringify([x.key, group.key]);
        const pair = pairs.get(id) ?? { x, group, ids: new Set<string>() };
        pair.ids.add(String(item.id));
        pairs.set(id, pair);
      }
    }
  }
  const response = new Map<string, Record<string, string | number>>();
  const schema: Record<string, string> = {};
  // oxlint-disable-next-line unicorn/no-array-sort -- toSorted is not in the web target; a fresh copy
  for (const { x, group, ids } of [...pairs.values()].sort((a, b) => b.ids.size - a.ids.size)) {
    const key = x.key ?? "none";
    const entry = response.get(key) ?? { key, name: x.name ?? "None", count: 0 };
    const groupKey = group.key ?? "none";
    schema[groupKey] = group.name ?? "None";
    entry[groupKey] = Number(entry[groupKey] ?? 0) + ids.size;
    entry.count = Number(entry.count) + ids.size;
    response.set(key, entry);
  }
  return { data: [...response.values()], schema };
};

const chartData = async (d: TData, request: TEdgeRequest) => {
  const range = rangeOf(request.params.date_filter);
  const type = request.params.type ?? "projects";
  if (type === "projects") return projectsChart(d, range);
  if (type === "work-items") return workItemsChart(d, range);
  if (type === "custom-work-items")
    return customChart(d, range, request.params.x_axis ?? "PRIORITY", request.params.group_by || undefined);
  throw new EdgeHttpError(400, { error: "Invalid type" });
};

// The workspace screen, and the work-item tabs opened from inside a project (peek view).
for (const base of ["/api/workspaces/:slug", "/api/workspaces/:slug/projects/:projectId"]) {
  route("GET", `${base}/advance-analytics`, async (request, context, params) =>
    tabData(await load(context, request, params), request)
  );
  route("GET", `${base}/advance-analytics-stats`, async (request, context, params) => {
    if ((request.params.type ?? "work-items") !== "work-items") throw new EdgeHttpError(400, { error: "Invalid type" });
    const data = await load(context, request, params);
    return params.projectId ? assigneeStats(data) : projectStats(data);
  });
  route("GET", `${base}/advance-analytics-charts`, async (request, context, params) =>
    chartData(await load(context, request, params), request)
  );
}
