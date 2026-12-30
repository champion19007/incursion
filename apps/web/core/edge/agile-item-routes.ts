/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Agile work items on the edge backend (phase 4g), answering the fork's endpoints (Django:
// app/views/agile.py and agile_operations.py) from the synced copy: the backlog, sprint and
// kanban lists, item details, history, votes, epics, sprint planning, reordering and board
// moves. The server checks every change (apps/edge/src/workspace/sync/agile-items.ts).

import { groupBy } from "lodash-es";
import { agileTotals, type TRow } from "@plane/edge-sync";
import { recordSnapshot } from "./agile-report-routes";
import { agileConfig, type TAgileOption } from "./agile-routes";
import { iso, MEMBER_REQUIRED, planningRole } from "./planning-tools";
import { one, route, rows, write, writeExplained, type TEdgeContext } from "./router";
import { bodyOf, scope, type TScope } from "./scope";
import { EdgeHttpError } from "./session";

const A = "/api/workspaces/:slug/projects/:projectId/agile";
const PAGE = 50;
const KINDS = new Set(["story", "task", "issue", "epic"]);
const ORDERS = ["backlog", "sprint", "kanban"] as const;
type TOrder = (typeof ORDERS)[number];

const MESSAGES = {
  codes: {
    member_required: MEMBER_REQUIRED,
    not_a_project_member: MEMBER_REQUIRED,
    agile_item_changed: "This item's agile properties changed. Reload before saving.",
    epic_has_items: "Unlink the epic's work items before changing its classification.",
    already_voted: "You have already voted for this work item.",
    cycle_completed: "This cycle has ended. Choose an unfinished cycle.",
    cycle_archived: "Choose an active cycle in this project.",
    transfer_needs_admin: "Transfer requires administrator access in both projects.",
    transfer_same_project: "Choose another project.",
    transfer_too_many: "Transfer at most 100 work items including descendants at a time.",
    transfer_archived_descendants: "Restore archived descendants before transferring this story.",
    transfer_has_time:
      "This work has time logged from before time tracking was removed. Moving it would delete that record, so it stays in this project.",
    transfer_schema_conflict: "The destination has conflicting planning properties. Align the project schemas first.",
    transfer_schema_limit: "The combined configuration exceeds the destination's schema limit.",
    transfer_too_large: "This work is too large to transfer at once. Transfer its sub-items separately.",
  },
  fields: {
    version: "Reload before saving.",
    kind: "Choose a classification. An epic cannot be linked beneath another epic.",
    issue_type: "Choose a configured issue type.",
    severity: "Choose a configured severity.",
    priority: "Choose a configured priority.",
    lane: "Choose a configured swimlane.",
    role_points: "Estimates need 0-10,000 points with up to two decimal places, or null for unknown.",
    attributes: "Choose valid values for the configured custom properties.",
    epic_ids: "Choose active epics in workspace projects you belong to.",
    cycle_id: "Choose an active cycle in this project.",
  },
};

const save = (...args: Parameters<typeof write>) => writeExplained(MESSAGES, ...args);

const parsed = <T>(value: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
};

// Reading items

const ITEM_SELECT = `
  SELECT w.*, a.id AS agile_id, a.kind, a.issue_type, a.severity, a.priority AS agile_priority, a.blocked_note,
    a.client_requirement, a.team_requirement, a.is_iocaine, a.lane, a.role_points, a.attributes, a.epic_ids,
    a.backlog_order, a.sprint_order, a.kanban_order, a.version AS agile_version,
    p.identifier AS project_identifier, s.name AS state_name, s.state_group, s.color AS state_color,
    c.name AS cycle_name, c.end_date AS cycle_end, par.name AS parent_name, par.sequence_id AS parent_sequence, par.project_id AS parent_project
  FROM work_items w
  JOIN projects p ON p.id = w.project_id
  LEFT JOIN agile_items a ON a.id = w.id
  LEFT JOIN states s ON s.id = w.state_id
  LEFT JOIN cycles c ON c.id = w.cycle_id
  LEFT JOIN work_items par ON par.id = w.parent_id`;

/** The details an item has without an agile row (Django's item_data defaults). */
const kindOf = (row: TRow) => (typeof row.kind === "string" ? row.kind : row.parent_id ? "task" : "story");

const rankOf = (row: TRow, order: TOrder) => {
  const own = row[`${order}_order`];
  return typeof own === "number" ? own : Number(row.sort_order);
};

const today = () => new Date().toISOString().slice(0, 10);

/** Where a sprint is in time: still going, to come, without dates, or over. */
const sprintStatus = (cycle: TRow) => {
  const start = String(cycle.start_date ?? "").slice(0, 10);
  const end = String(cycle.end_date ?? "").slice(0, 10);
  if (end && end < today()) return "ended";
  if (!start) return "draft";
  return start > today() ? "upcoming" : "current";
};

/** Each task straight after the work item it belongs to, where that item is in the list too. */
const underParents = (list: TRow[]) => {
  const ids = new Set(list.map((row) => row.id));
  const children = groupBy(list, (row) => (ids.has(row.parent_id!) ? row.parent_id : "top"));
  const withChildren = (row: TRow): TRow[] => [row, ...(children[String(row.id)] ?? []).flatMap(withChildren)];
  return (children.top ?? []).flatMap(withChildren);
};

type TContext = {
  names: Map<string, string>;
  labels: Map<string, TRow>;
  /** Work items in each epic, and how many are done. */
  epicCounts: Map<string, { total: number; completed: number }>;
};

const contextFor = async (context: TEdgeContext, s: TScope): Promise<TContext> => {
  const names = new Map(
    (await context.api.members(s.workspace.slug).catch(() => [])).map((m) => [m.userId, m.displayName])
  );
  const labels = new Map((await rows(s.copy, "SELECT * FROM labels")).map((label) => [String(label.id), label]));
  const epicCounts = new Map<string, { total: number; completed: number }>();
  const linked = await rows(
    s.copy,
    `SELECT e.value AS epic_id, st.state_group FROM agile_items a, json_each(a.epic_ids) e
     JOIN work_items w ON w.id = a.id LEFT JOIN states st ON st.id = w.state_id
     WHERE w.archived_at IS NULL`
  );
  for (const row of linked) {
    const counts = epicCounts.get(String(row.epic_id)) ?? { total: 0, completed: 0 };
    counts.total += 1;
    if (row.state_group === "completed") counts.completed += 1;
    epicCounts.set(String(row.epic_id), counts);
  }
  return { names, labels, epicCounts };
};

/** An item as Django's item_data shows it. */
const itemData = (row: TRow, c: TContext) => {
  const points = parsed<Record<string, string | null>>(row.role_points ?? "{}", {});
  const values = Object.values(points).filter((value): value is string => value !== null);
  // Hundredths are exact: points have at most two decimal places.
  const total = values.reduce((sum, value) => sum + Math.round(Number(value) * 100), 0);
  const sameProjectParent = row.parent_id && row.parent_project === row.project_id;
  const epics = c.epicCounts.get(String(row.id));
  return {
    id: String(row.id),
    name: String(row.name),
    identifier: `${String(row.project_identifier)}-${String(row.sequence_id)}`,
    state_id: (row.state_id as string | null) ?? null,
    state_name: String(row.state_name ?? "No state"),
    state_group: String(row.state_group ?? "backlog"),
    parent_id: (row.parent_id as string | null) ?? null,
    parent_name: sameProjectParent ? String(row.parent_name) : null,
    parent_identifier: sameProjectParent ? `${String(row.project_identifier)}-${String(row.parent_sequence)}` : null,
    priority: String(row.priority),
    target_date: (row.target_date as string | null) ?? null,
    updated_at: iso(row.updated_at),
    state_color: String(row.state_color ?? ""),
    assignees: parsed<string[]>(row.assignee_ids, []).map((id) => ({ id, name: c.names.get(id) ?? "" })),
    labels: parsed<string[]>(row.label_ids, []).flatMap((id) => {
      const label = c.labels.get(id);
      return label ? [{ id, name: String(label.name), color: String(label.color) }] : [];
    }),
    kind: kindOf(row),
    issue_type: String(row.issue_type ?? ""),
    severity: String(row.severity ?? "normal"),
    agile_priority: String(row.agile_priority ?? ""),
    blocked_note: String(row.blocked_note ?? ""),
    client_requirement: row.client_requirement === 1,
    team_requirement: row.team_requirement === 1,
    is_iocaine: row.is_iocaine === 1,
    lane: String(row.lane ?? ""),
    role_points: points,
    total_role_points: values.length > 0 ? String(total / 100) : null,
    linked_items: epics?.total ?? 0,
    completed_linked_items: epics?.completed ?? 0,
    unestimated_roles: Object.values(points).filter((value) => value === null).length,
    attributes: parsed<Record<string, unknown>>(row.attributes ?? "{}", {}),
    version: Number(row.agile_version ?? 0),
    epic_ids: parsed<string[]>(row.epic_ids ?? "[]", []),
    cycles: row.cycle_id ? [{ id: String(row.cycle_id), name: String(row.cycle_name ?? "") }] : [],
  };
};

// Archived work is hidden everywhere but the archive list (Django: visible_items).
const itemRows = (s: TScope, projectId: string) =>
  rows(s.copy, `${ITEM_SELECT} WHERE w.project_id = ? AND w.archived_at IS NULL`, projectId);

const itemRow = async (s: TScope, projectId: string, itemId: string) => {
  const row = await one(
    s.copy,
    `${ITEM_SELECT} WHERE w.id = ? AND w.project_id = ? AND w.archived_at IS NULL`,
    itemId,
    projectId
  );
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  return row;
};

const answerItem = async (context: TEdgeContext, s: TScope, projectId: string, itemId: string) =>
  itemData(await itemRow(s, projectId, itemId), await contextFor(context, s));

/** Django's search: a name, or a number like 12, #12 or LCH-12. */
const searchMatches = (row: TRow, search: string) => {
  const text = search.trim();
  if (!text) return true;
  const number = /^(?:[A-Za-z0-9_]+-|#)?(\d+)$/.exec(text)?.[1];
  return (
    String(row.name).toLocaleLowerCase().includes(text.toLocaleLowerCase()) ||
    (number !== undefined && Number(row.sequence_id) === Number(number))
  );
};

const pageOf = <T>(list: T[], params: Record<string, string | undefined>) => {
  const number = Number(params.page ?? 1);
  if (!Number.isInteger(number) || number < 1) throw new EdgeHttpError(400, { page: ["Enter a valid page."] });
  const offset = (number - 1) * PAGE;
  return {
    slice: list.slice(offset, offset + PAGE),
    count: list.length,
    next_page: offset + PAGE < list.length ? number + 1 : null,
  };
};

// Backlog, sprint and kanban lists

const filtered = async (s: TScope, projectId: string, p: Record<string, string | undefined>) => {
  const order = (p.order ?? "backlog") as TOrder;
  if (!ORDERS.includes(order)) throw new EdgeHttpError(400, { order: [`"${order}" is not a valid choice.`] });
  if (p.kind && !KINDS.has(p.kind)) throw new EdgeHttpError(400, { kind: [`"${p.kind}" is not a valid choice.`] });
  const config = await agileConfig(s, projectId);
  if (p.cycle && p.cycle !== "backlog") {
    const cycle = await one(
      s.copy,
      "SELECT 1 FROM cycles WHERE id = ? AND project_id = ? AND archived_at IS NULL",
      p.cycle,
      projectId
    );
    if (!cycle) throw new EdgeHttpError(404, { detail: "Not found." });
  }
  const priority = p.priority ? config.priorities.find((option) => option.id === p.priority) : undefined;
  // The backlog to plan from: open work, with what an ended sprint left unfinished back in it. Epics have their own page.
  const open = p.open === "true";
  const closed = (row: TRow) => row.state_group === "completed" || row.state_group === "cancelled";
  const planned = (row: TRow) =>
    Boolean(row.cycle_id) && !(open && row.cycle_end && String(row.cycle_end).slice(0, 10) < today());
  const list = (await itemRows(s, projectId)).filter((row) => {
    if (open && (closed(row) || (kindOf(row) === "epic" && p.kind !== "epic"))) return false;
    if (p.issue_type && row.issue_type !== p.issue_type) return false;
    if (p.kind && kindOf(row) !== p.kind) return false;
    if (p.cycle === "backlog" && planned(row)) return false;
    if (p.cycle && p.cycle !== "backlog" && row.cycle_id !== p.cycle) return false;
    if (p.search && !searchMatches(row, p.search)) return false;
    if (p.lane === "_unassigned" && row.lane) return false;
    if (p.lane && p.lane !== "_unassigned" && row.lane !== p.lane) return false;
    if (p.severity && String(row.severity ?? "normal") !== p.severity) return false;
    if (p.priority && (!priority || row.agile_priority !== priority.id || row.priority !== priority.level))
      return false;
    if (p.blocked !== undefined && (String(row.blocked_note ?? "") !== "") !== (p.blocked === "true")) return false;
    if (p.state && row.state_id !== p.state) return false;
    return true;
  });
  list.sort((a, b) => rankOf(a, order) - rankOf(b, order) || String(a.id).localeCompare(String(b.id)));
  return { list: order === "kanban" ? list : underParents(list), config };
};

/** A cell for a spreadsheet: text that a spreadsheet would run as a formula is quoted. */
const safe = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /^\s*[=+\-@\t\r\n]/.test(text) ? `'${text}` : text;
};

const csvLine = (cells: unknown[]) =>
  cells
    .map(safe)
    .map((cell) => (/[",\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell))
    .join(",");

const nameOf = (options: TAgileOption[], id: string, fallback = "") =>
  options.find((option) => option.id === id)?.name ?? fallback;

/** The backlog as Django's CSV export writes it. */
const csvOf = (items: ReturnType<typeof itemData>[], config: Awaited<ReturnType<typeof agileConfig>>) => {
  const header = [
    "Reference",
    "Title",
    "Classification",
    "Issue type",
    "State",
    "Priority",
    "Severity",
    "Swimlane",
    "Blocked reason",
    "Client requirement",
    "Team requirement",
    "Cycles",
    "Due date",
    "Discipline points",
    ...config.roles.map((role) => role.name),
    ...config.fields.map((field) => field.name),
  ];
  const lines = items.map((item) => {
    const option = config.priorities.find((o) => o.id === item.agile_priority);
    return [
      item.identifier,
      item.name,
      item.kind,
      nameOf(config.types, item.issue_type),
      item.state_name,
      option && option.level === item.priority ? option.name : item.priority,
      nameOf(config.severities, item.severity, item.severity),
      nameOf(config.lanes, item.lane),
      item.blocked_note,
      item.client_requirement ? "True" : "False",
      item.team_requirement ? "True" : "False",
      item.cycles.map((cycle) => cycle.name).join(", "),
      item.target_date,
      item.total_role_points,
      ...config.roles.map((role) => item.role_points[role.id]),
      ...config.fields.map((field) => item.attributes[field.id]),
    ];
  });
  return [header, ...lines].map(csvLine).join("\r\n") + "\r\n";
};

route("GET", `${A}/backlog`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const { list, config } = await filtered(s, projectId!, request.params);
  const c = await contextFor(context, s);
  if (request.params.export === "csv") {
    if (list.length > 10_000) {
      throw new EdgeHttpError(400, { detail: "Narrow the filters to at most 10,000 work items per export." });
    }
    return new Blob(
      [
        csvOf(
          list.map((row) => itemData(row, c)),
          config
        ),
      ],
      { type: "text/csv;charset=utf-8" }
    );
  }
  const { slice, count, next_page } = pageOf(list, request.params);
  return { results: slice.map((row) => itemData(row, c)), count, next_page };
});

/** Several work items at once, of one kind, optionally as tasks of a top-level item. */
route("POST", `${A}/backlog`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const input = bodyOf(request.body);
  const names = Array.isArray(input.names) ? input.names.map((name) => String(name ?? "").trim()) : [];
  if (names.length < 1 || names.length > 50 || names.some((name) => !name || name.length > 255)) {
    throw new EdgeHttpError(400, { names: ["Enter 1-50 names of up to 255 characters."] });
  }
  const kind = String(input.kind ?? "story");
  if (!KINDS.has(kind)) throw new EdgeHttpError(400, { kind: [`"${kind}" is not a valid choice.`] });
  const parentId = typeof input.parent_id === "string" && input.parent_id ? input.parent_id : null;
  if (parentId) {
    const parent = await itemRow(s, projectId!, parentId);
    if (parent.parent_id || kind !== "task") {
      throw new EdgeHttpError(400, { parent_id: ["Choose a top-level work item when adding tasks."] });
    }
  }
  const created: string[] = [];
  for (const name of names) {
    const itemId = context.newId();
    // oxlint-disable-next-line no-await-in-loop -- each work item is its own checked operation
    await save(context, s.copy, "work_item", "create", itemId, {
      project_id: projectId,
      name,
      ...(parentId ? { parent_id: parentId } : {}),
    });
    // oxlint-disable-next-line no-await-in-loop -- in order, after its work item
    await save(context, s.copy, "agile_item", "create", itemId, { version: 0, kind });
    created.push(itemId);
  }
  const c = await contextFor(context, s);
  const found = await Promise.all(created.map((itemId) => itemRow(s, projectId!, itemId)));
  return found.map((row) => itemData(row, c));
});

// One item

route("GET", `${A}/items/:itemId`, async (_r, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  return answerItem(context, s, projectId!, itemId!);
});

const PROPERTIES = [
  "kind",
  "issue_type",
  "severity",
  "priority",
  "blocked_note",
  "client_requirement",
  "team_requirement",
  "is_iocaine",
  "lane",
  "role_points",
  "attributes",
  "epic_ids",
];

route("PATCH", `${A}/items/:itemId`, async (request, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const row = await itemRow(s, projectId!, itemId!);
  const input = bodyOf(request.body);
  const fields: Record<string, unknown> = { version: input.version };
  for (const key of PROPERTIES) if (key in input) fields[key] = input[key];
  // Django merges estimates and custom values into what is there.
  for (const key of ["role_points", "attributes"]) {
    if (fields[key] && typeof fields[key] === "object" && !Array.isArray(fields[key])) {
      fields[key] = { ...parsed<Record<string, unknown>>(row[key] ?? "{}", {}), ...(fields[key] as object) };
    }
  }
  await save(context, s.copy, "agile_item", row.agile_id ? "update" : "create", itemId!, fields);
  return answerItem(context, s, projectId!, itemId!);
});

route("GET", `${A}/items/:itemId/history`, async (request, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  await itemRow(s, projectId!, itemId!);
  const names = new Map((await context.api.members(slug!).catch(() => [])).map((m) => [m.userId, m.displayName]));
  // Epics the person cannot see are left out of epic changes.
  const epics = new Set(
    (await rows(s.copy, "SELECT id FROM agile_items WHERE kind = 'epic'")).map((r) => String(r.id))
  );
  const list = await rows(
    s.copy,
    "SELECT * FROM agile_changes WHERE work_item_id = ? ORDER BY created_at DESC, version DESC, id",
    itemId
  );
  const { slice, count, next_page } = pageOf(list, request.params);
  return {
    count,
    next_page,
    results: slice.map((change) => {
      const changes = parsed<Record<string, { before: unknown; after: unknown }>>(change.changes, {});
      if (changes.epic_ids) {
        const visible = (value: unknown) => (Array.isArray(value) ? value.filter((id) => epics.has(String(id))) : []);
        changes.epic_ids = { before: visible(changes.epic_ids.before), after: visible(changes.epic_ids.after) };
      }
      return {
        id: String(change.id),
        version: Number(change.version),
        created_at: iso(change.created_at),
        actor: names.get(String(change.created_by)) || "Former member",
        changes,
      };
    }),
  };
});

// Votes

const votesOf = async (s: TScope, itemId: string) => {
  const votes = await rows(s.copy, "SELECT id, user_id FROM votes WHERE work_item_id = ?", itemId);
  return {
    votes: votes.length,
    voted: votes.some((vote) => vote.user_id === s.me.id),
    mine: votes.find((v) => v.user_id === s.me.id),
  };
};

route("GET", `${A}/items/:itemId/vote`, async (_r, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  await itemRow(s, projectId!, itemId!);
  const { votes, voted } = await votesOf(s, itemId!);
  return { votes, voted };
});

route("POST", `${A}/items/:itemId/vote`, async (_r, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  await itemRow(s, projectId!, itemId!);
  if (!(await votesOf(s, itemId!)).voted) {
    await save(context, s.copy, "vote", "create", context.newId(), { work_item_id: itemId });
  }
  const { votes, voted } = await votesOf(s, itemId!);
  return { votes, voted };
});

route("DELETE", `${A}/items/:itemId/vote`, async (_r, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  await itemRow(s, projectId!, itemId!);
  const { mine } = await votesOf(s, itemId!);
  if (mine) await save(context, s.copy, "vote", "delete", String(mine.id));
  const { votes, voted } = await votesOf(s, itemId!);
  return { votes, voted };
});

// Epics and sprints

/** Epics in any project the person is an admin or member of (their copy holds exactly those). */
route("GET", `${A}/epics`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const epics = (
    await rows(
      s.copy,
      `SELECT w.id, w.name, w.sequence_id, p.identifier FROM agile_items a
       JOIN work_items w ON w.id = a.id JOIN projects p ON p.id = w.project_id
       WHERE a.kind = 'epic' AND w.archived_at IS NULL ORDER BY w.name, w.id`
    )
  ).filter((row) => searchMatches(row, String(request.params.search ?? "")));
  const { slice, count, next_page } = pageOf(epics, request.params);
  return {
    count,
    next_page,
    results: slice.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      identifier: `${String(row.identifier)}-${String(row.sequence_id)}`,
    })),
  };
});

route("GET", `${A}/cycles`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const search = String(request.params.search ?? "").toLocaleLowerCase();
  const cycles = (
    await rows(s.copy, "SELECT * FROM cycles WHERE project_id = ? AND archived_at IS NULL", projectId)
  ).filter((cycle) => String(cycle.name).toLocaleLowerCase().includes(search));
  // The sprint being worked on, then the next ones, then those without dates, then the ended ones, newest first.
  const place = { current: 0, upcoming: 1, draft: 2, ended: 3 };
  cycles.sort(
    (a, b) =>
      place[sprintStatus(a)] - place[sprintStatus(b)] ||
      String(a.start_date ?? "").localeCompare(String(b.start_date ?? "")) * (sprintStatus(a) === "ended" ? -1 : 1) ||
      Number(b.created_at) - Number(a.created_at) ||
      String(a.id).localeCompare(String(b.id))
  );
  const items = await itemRows(s, projectId!);
  const { slice, count, next_page } = pageOf(cycles, request.params);
  return {
    count,
    next_page,
    results: slice.map((cycle) => {
      const inside = items.filter((item) => item.cycle_id === cycle.id);
      return {
        id: String(cycle.id),
        name: String(cycle.name),
        status: sprintStatus(cycle),
        start_date: (cycle.start_date as string | null) ?? null,
        end_date: (cycle.end_date as string | null) ?? null,
        total: inside.length,
        completed: inside.filter((item) => item.state_group === "completed").length,
        blocked: inside.filter((item) => String(item.blocked_note ?? "") !== "").length,
        // Planned points against what the team can take on (Taiga's sprint "disponibility").
        points: agileTotals(inside, []).points,
        availability:
          cycle.availability === null || cycle.availability === undefined ? null : Number(cycle.availability),
      };
    }),
  };
});

/** Sets how many points the team can take on in a sprint: { availability: number | null }. */
route("POST", `${A}/cycles/:cycleId/availability`, async (request, context, { slug, projectId, cycleId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  if (!(await one(s.copy, "SELECT id FROM cycles WHERE id = ? AND project_id = ?", cycleId, projectId))) {
    throw new EdgeHttpError(404, { detail: "Not found." });
  }
  const value = bodyOf(request.body).availability;
  const availability = value === null || value === "" || value === undefined ? null : Number(value);
  await writeExplained(
    { codes: {}, fields: { availability: "Enter a number of points from 0 to 100,000." } },
    context,
    s.copy,
    "cycle",
    "update",
    cycleId!,
    { availability }
  );
  return { availability };
});

/** Sprint planning: puts work items (and their tasks) in a cycle, or back in the backlog. */
route("POST", `${A}/assign`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const input = bodyOf(request.body);
  const wanted = Array.isArray(input.issue_ids) ? [...new Set(input.issue_ids.map(String))] : [];
  if (wanted.length < 1 || wanted.length > 100) {
    throw new EdgeHttpError(400, { issue_ids: ["Choose 1-100 work items."] });
  }
  const cycleId = typeof input.cycle_id === "string" && input.cycle_id ? input.cycle_id : null;
  if (cycleId) {
    const cycle = await one(
      s.copy,
      "SELECT end_date FROM cycles WHERE id = ? AND project_id = ? AND archived_at IS NULL",
      cycleId,
      projectId
    );
    if (!cycle) throw new EdgeHttpError(400, { cycle_id: [MESSAGES.fields.cycle_id] });
    if (typeof cycle.end_date === "string" && cycle.end_date.slice(0, 10) < today()) {
      throw new EdgeHttpError(400, { cycle_id: [MESSAGES.codes.cycle_completed] });
    }
  }
  const items = await itemRows(s, projectId!);
  const byId = new Map(items.map((item) => [String(item.id), item]));
  if (!wanted.every((id) => byId.has(id))) {
    throw new EdgeHttpError(400, { issue_ids: ["Choose active work items from this project."] });
  }
  const ids = new Set(wanted);
  if (input.include_children !== false) {
    for (const item of items)
      if (typeof item.parent_id === "string" && wanted.includes(item.parent_id)) ids.add(String(item.id));
  }
  for (const itemId of ids) {
    if ((byId.get(itemId)!.cycle_id ?? null) === cycleId) continue;
    // oxlint-disable-next-line no-await-in-loop -- each work item is its own checked operation
    await save(context, s.copy, "work_item", "update", itemId, { cycle_id: cycleId });
  }
  return { updated: ids.size };
});

// Ordering and the board

/**
 * Puts an item before or after another in one of the three orders: its rank becomes the midpoint
 * of its new neighbours, so one item changes (Django renumbers them all). When the ranks get too
 * close to split, the whole list is renumbered as Django does.
 */
const reorder = async (
  context: TEdgeContext,
  s: TScope,
  projectId: string,
  itemId: string,
  anchorId: string,
  position: string,
  order: TOrder
) => {
  if (itemId === anchorId)
    throw new EdgeHttpError(400, { non_field_errors: ["Choose another work item as the position."] });
  const list = await itemRows(s, projectId);
  list.sort((a, b) => rankOf(a, order) - rankOf(b, order) || String(a.id).localeCompare(String(b.id)));
  const moving = list.find((row) => row.id === itemId);
  if (!moving || !list.some((row) => row.id === anchorId)) throw new EdgeHttpError(404, { detail: "Not found." });
  const others = list.filter((row) => row.id !== itemId);
  const index = others.findIndex((row) => row.id === anchorId) + (position === "after" ? 1 : 0);
  const before = others[index - 1];
  const after = others[index];
  const low = before ? rankOf(before, order) : (after ? rankOf(after, order) : 0) - 20_000;
  const high = after ? rankOf(after, order) : low + 20_000;
  const rank = (low + high) / 2;
  const field = `${order}_order`;
  const setRank = (row: TRow, value: number) =>
    save(context, s.copy, "agile_item", row.agile_id ? "update" : "create", String(row.id), { [field]: value });
  if (rank > low && rank < high) {
    await setRank(moving, rank);
    return;
  }
  const renumbered = [...others.slice(0, index), moving, ...others.slice(index)];
  for (const [position_, row] of renumbered.entries()) {
    // oxlint-disable-next-line no-await-in-loop -- one checked operation per item
    await setRank(row, (position_ + 1) * 10_000);
  }
};

route("POST", `${A}/items/:itemId/reorder`, async (request, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const input = bodyOf(request.body);
  const order = String(input.order ?? "backlog") as TOrder;
  if (!ORDERS.includes(order)) throw new EdgeHttpError(400, { order: [`"${order}" is not a valid choice.`] });
  if (input.position !== "before" && input.position !== "after") {
    throw new EdgeHttpError(400, { position: ["Choose before or after."] });
  }
  await reorder(context, s, projectId!, itemId!, String(input.anchor_id ?? ""), input.position, order);
  return { detail: `${order.charAt(0).toUpperCase()}${order.slice(1)} order saved.` };
});

/** A card moved on the board: another state, swimlane or place. */
route("POST", `${A}/items/:itemId/move`, async (request, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const input = bodyOf(request.body);
  const row = await itemRow(s, projectId!, itemId!);
  if (
    Number(input.version) !== Number(row.agile_version ?? 0) ||
    (input.expected_state ?? null) !== (row.state_id ?? null)
  ) {
    throw new EdgeHttpError(409, { detail: "This card changed. Refresh the board before moving it." });
  }
  const config = await agileConfig(s, projectId!);
  if (typeof input.state_id === "string" && input.state_id !== row.state_id) {
    const state = await one(s.copy, "SELECT id FROM states WHERE id = ? AND project_id = ?", input.state_id, projectId);
    if (!state) throw new EdgeHttpError(404, { detail: "Not found." });
    // The classification's workflow, when one is set, lists the states it may move to.
    const workflow = config.workflows[kindOf(row)] ?? [];
    if (workflow.length > 0 && !workflow.includes(input.state_id)) {
      throw new EdgeHttpError(400, { state_id: ["This state is outside the classification's workflow."] });
    }
    await save(context, s.copy, "work_item", "update", itemId!, { state_id: input.state_id });
  }
  if (typeof input.lane === "string" && input.lane !== String(row.lane ?? "")) {
    if (input.lane && !config.lanes.some((lane) => lane.id === input.lane)) {
      throw new EdgeHttpError(400, { lane: [MESSAGES.fields.lane] });
    }
    await save(context, s.copy, "agile_item", row.agile_id ? "update" : "create", itemId!, {
      version: Number(row.agile_version ?? 0),
      lane: input.lane,
    });
  }
  if (typeof input.anchor_id === "string" && input.anchor_id) {
    await reorder(context, s, projectId!, itemId!, input.anchor_id, String(input.position ?? "before"), "kanban");
  }
  // The server sets the time; any value that is not null archives.
  if (input.archive === true) await save(context, s.copy, "work_item", "update", itemId!, { archived_at: 1 });
  // Django updates today's report snapshot after a board move. Someone whose role does not
  // allow reports still moves the card; only the snapshot is skipped.
  await recordSnapshot(context, s, projectId!).catch(() => undefined);
  return input.archive === true ? { archived: true } : answerItem(context, s, projectId!, itemId!);
});

// The archive

/** Archived work, newest first (Django: AgileArchiveEndpoint.get). */
route("GET", `${A}/archive`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const archived = await rows(
    s.copy,
    `SELECT w.id, w.name, w.sequence_id, w.archived_at, p.identifier FROM work_items w
     JOIN projects p ON p.id = w.project_id WHERE w.project_id = ? AND w.archived_at IS NOT NULL
     ORDER BY w.archived_at DESC, w.updated_at DESC, w.id`,
    projectId
  );
  const { slice, count, next_page } = pageOf(archived, request.params);
  return {
    count,
    next_page,
    results: slice.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      identifier: `${String(row.identifier)}-${String(row.sequence_id)}`,
      archived_at: iso(row.archived_at),
    })),
  };
});

/** Restores an archived work item. */
route("POST", `${A}/archive`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const itemId = String(bodyOf(request.body).issue_id ?? "");
  const row = await one(
    s.copy,
    "SELECT id FROM work_items WHERE id = ? AND project_id = ? AND archived_at IS NOT NULL",
    itemId,
    projectId
  );
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  await save(context, s.copy, "work_item", "update", itemId, { archived_at: null });
  await recordSnapshot(context, s, projectId!).catch(() => undefined);
  return { restored: true };
});

// Moving to another project

const PROJECT_ADMIN = 20;

/** Active projects the person administers: only between those can work be moved. */
const adminProjects = (s: TScope) =>
  rows(
    s.copy,
    `SELECT p.id, p.name, p.identifier FROM projects p JOIN project_members m ON m.project_id = p.id
     WHERE m.user_id = ? AND m.role = ? AND p.archived_at IS NULL ORDER BY p.name, p.id`,
    s.me.id,
    PROJECT_ADMIN
  );

const references = async (s: TScope, ids: string[]) =>
  new Map(
    (
      await rows(
        s.copy,
        `SELECT w.id, w.sequence_id, p.identifier FROM work_items w JOIN projects p ON p.id = w.project_id
         WHERE w.id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(ids)
      )
    ).map((row) => [String(row.id), `${String(row.identifier)}-${String(row.sequence_id)}`])
  );

/** Where an item may be moved to (Django: AgileTransferEndpoint.get). */
route("GET", `${A}/items/:itemId/transfer`, async (_r, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  await itemRow(s, projectId!, itemId!);
  const mine = await adminProjects(s);
  if (!mine.some((project) => project.id === projectId)) {
    throw new EdgeHttpError(403, { detail: "Project administrators can transfer work." });
  }
  return mine
    .filter((project) => project.id !== projectId)
    .map((project) => ({
      id: String(project.id),
      name: String(project.name),
      identifier: String(project.identifier),
    }));
});

/** Moves an item and everything beneath it; the server checks and renumbers (sync/transfer.ts). */
route("POST", `${A}/items/:itemId/transfer`, async (request, context, { slug, projectId, itemId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const input = bodyOf(request.body);
  const row = await itemRow(s, projectId!, itemId!);
  if (input.updated_at !== iso(row.updated_at)) {
    throw new EdgeHttpError(409, { detail: "The work item changed. Reload before transferring." });
  }
  // The answer names the new references, which only the server gives out.
  if ((await s.copy.status()) !== "live") throw new EdgeHttpError(400, { detail: "Go online to transfer work." });
  const moving = (
    await rows(
      s.copy,
      `WITH RECURSIVE tree(id) AS (
         SELECT ? UNION SELECT w.id FROM work_items w JOIN tree ON w.parent_id = tree.id WHERE w.project_id = ?
       ) SELECT w.id FROM tree JOIN work_items w ON w.id = tree.id ORDER BY w.sequence_id`,
      itemId,
      projectId
    )
  ).map((item) => String(item.id));
  const before = await references(s, moving);
  await save(context, s.copy, "work_item", "update", itemId!, { project_id: String(input.project_id ?? "") });
  const after = await references(s, moving);
  return {
    transferred: moving.length,
    references: moving.map((id) => ({ id, before: before.get(id) ?? "", after: after.get(id) ?? "" })),
  };
});
