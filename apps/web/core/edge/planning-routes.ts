/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Cycles and modules on the edge backend (phase 3), answered from the synced copy. Moving work
// items in and out of them is an update of the work item's cycle_id or module_ids.

import type { TRow } from "@plane/edge-sync";
import { queryWorkItems } from "./issue-query";
import type { ILocalCopy } from "./local-copy";
import {
  CYCLE_FIELDS,
  MODULE_FIELDS,
  emptyProgress,
  moduleLinksOf,
  toCycle,
  toModule,
  type TProgress,
  type TWorkItem,
} from "./mappers";
import { favoriteIds, notFound, one, route, rows, write, type TEdgeContext } from "./router";
import { bodyOf, fieldsFor, scope, type TScope } from "./scope";
import { OUT_OF_INTAKE, toItem, workItemsOf } from "./work-item-routes";
import { EdgeHttpError } from "./session";

const today = () => new Date().toISOString().slice(0, 10);

/** Dates from the UI may carry a time; edge stores the day. */
const normaliseDates = (fields: Record<string, unknown>) => {
  for (const key of ["start_date", "end_date", "target_date"]) {
    if (typeof fields[key] === "string") fields[key] = (fields[key] as string).slice(0, 10);
  }
  return fields;
};

const PLANNING_ITEM_SELECT = `
  SELECT w.*, s.state_group AS state_group, ep.value AS estimate_value,
    (SELECT count(*) FROM work_items c WHERE c.parent_id = w.id) AS sub_count,
    (SELECT count(*) FROM work_item_links l WHERE l.work_item_id = w.id) AS link_count,
    (SELECT count(*) FROM work_item_attachments a WHERE a.work_item_id = w.id) AS attachment_count
  FROM work_items w
  LEFT JOIN states s ON s.id = w.state_id
  LEFT JOIN estimate_points ep ON ep.id = w.estimate_point
`;

const parseEstimate = (value: unknown): number => {
  if (typeof value !== "string" && typeof value !== "number") return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

type TPlannedItem = TWorkItem & { estimate_points_value: number };

const progressOf = (items: TPlannedItem[]): TProgress => {
  const progress = emptyProgress();
  for (const item of items) {
    progress.total_issues += 1;
    const points = item.estimate_points_value;
    progress.total_estimate_points += points;
    const group = item.state__group;
    if (group === "completed") {
      progress.completed_issues += 1;
      progress.completed_estimate_points += points;
    } else if (group === "cancelled") {
      progress.cancelled_issues += 1;
      progress.cancelled_estimate_points += points;
    } else if (group === "started") {
      progress.started_issues += 1;
      progress.started_estimate_points += points;
    } else if (group === "unstarted") {
      progress.unstarted_issues += 1;
      progress.unstarted_estimate_points += points;
    } else {
      progress.backlog_issues += 1;
      progress.backlog_estimate_points += points;
    }
  }
  return progress;
};

const itemsIn = async (copy: ILocalCopy, where: string, ...bindings: unknown[]): Promise<TPlannedItem[]> => {
  const list = await rows(copy, `${PLANNING_ITEM_SELECT} WHERE (${where}) AND ${OUT_OF_INTAKE}`, ...bindings);
  return list.map((row) => Object.assign(toItem(row), { estimate_points_value: parseEstimate(row.estimate_value) }));
};

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** The day (UTC) each completed item was completed: its last state change, else its last update. */
const completedDays = async (copy: ILocalCopy, items: TPlannedItem[]) => {
  const done = items.filter((item) => item.state__group === "completed");
  if (done.length === 0) return new Map<string, string>();
  const changed = await rows(
    copy,
    `SELECT work_item_id, max(created_at) AS at FROM work_item_activities
     WHERE field = 'state' AND work_item_id IN (SELECT value FROM json_each(?)) GROUP BY work_item_id`,
    JSON.stringify(done.map((item) => item.id))
  );
  const at = new Map(changed.map((row) => [String(row.work_item_id), new Date(Number(row.at) * 1000).toISOString()]));
  return new Map(done.map((item) => [item.id, (at.get(item.id) ?? item.updated_at).slice(0, 10)]));
};

/**
 * Burn-down and breakdowns for a cycle or module: for each day
 * from start to end, what is still pending (null for days to come), and totals per assignee and
 * label. "points" weighs items by estimate; "issues" counts them.
 */
const distributionOf = async (
  context: TEdgeContext,
  s: TScope,
  items: TPlannedItem[],
  start: unknown,
  end: unknown,
  type: "issues" | "points"
) => {
  const weight = (item: TPlannedItem) => (type === "points" ? item.estimate_points_value : 1);
  const days = await completedDays(s.copy, items);
  const isDone = (item: TPlannedItem) => days.has(item.id);
  const total = items.reduce((sum, item) => sum + weight(item), 0);

  const completion_chart: Record<string, number | null> = {};
  if (typeof start === "string" && typeof end === "string") {
    const now = today();
    for (let day = start.slice(0, 10); day <= end.slice(0, 10); day = nextDay(day)) {
      const completed = items.reduce((sum, item) => sum + ((days.get(item.id) ?? "9999") <= day ? weight(item) : 0), 0);
      completion_chart[day] = day > now ? null : total - completed;
    }
  }

  const totals = (group: TPlannedItem[]) => {
    const all = group.reduce((sum, item) => sum + weight(item), 0);
    const completed = group.filter(isDone).reduce((sum, item) => sum + weight(item), 0);
    return type === "points"
      ? { total_estimates: all, completed_estimates: completed, pending_estimates: all - completed }
      : { total_issues: all, completed_issues: completed, pending_issues: all - completed };
  };
  const byKey = (keysOf: (item: TPlannedItem) => string[]) => {
    const groups = new Map<string | null, TPlannedItem[]>();
    for (const item of items) {
      const keys = keysOf(item);
      for (const key of keys.length > 0 ? keys : [null]) groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return groups;
  };

  const names = new Map(
    (await context.api.members(s.workspace.slug).catch(() => [])).map((m) => [m.userId, m.displayName])
  );
  const labelRows = await rows(s.copy, "SELECT id, name, color FROM labels");
  const labels = new Map(labelRows.map((row) => [String(row.id), row]));
  return {
    completion_chart,
    assignees: [...byKey((item) => item.assignee_ids)].map(([id, group]) =>
      Object.assign(
        {
          assignee_id: id,
          display_name: id ? (names.get(id) ?? "") : null,
          first_name: id ? (names.get(id) ?? "") : null,
          last_name: id ? "" : null,
          avatar_url: null,
        },
        totals(group)
      )
    ),
    labels: [...byKey((item) => item.label_ids)].map(([id, group]) =>
      Object.assign(
        {
          label_id: id,
          label_name: id ? String(labels.get(id)?.name ?? "") : null,
          color: id ? String(labels.get(id)?.color ?? "") : null,
        },
        totals(group)
      )
    ),
  };
};

// Cycles

const cycleView = async (s: TScope, row: TRow) =>
  toCycle(row, {
    workspaceId: s.workspace.id,
    favorite: (await favoriteIds(s.copy)).has(String(row.id)),
    today: today(),
    progress: progressOf(await itemsIn(s.copy, "w.cycle_id = ?", row.id)),
  });

const batchedProgressByCycle = async (copy: ILocalCopy, cycleIds: string[]) => {
  const byCycle = new Map<string, TProgress>();
  if (cycleIds.length === 0) return byCycle;
  const rowsList = await rows(
    copy,
    `SELECT w.cycle_id AS cid, s.state_group AS state_group, ep.value AS estimate_value
     FROM work_items w
     LEFT JOIN states s ON s.id = w.state_id
     LEFT JOIN estimate_points ep ON ep.id = w.estimate_point
     WHERE w.cycle_id IN (SELECT value FROM json_each(?)) AND ${OUT_OF_INTAKE}`,
    JSON.stringify(cycleIds)
  );
  for (const r of rowsList) {
    const cid = String(r.cid);
    const p = byCycle.get(cid) ?? emptyProgress();
    const pts = parseEstimate(r.estimate_value);
    p.total_issues += 1;
    p.total_estimate_points += pts;
    const g = String(r.state_group ?? "");
    if (g === "completed") {
      p.completed_issues += 1;
      p.completed_estimate_points += pts;
    } else if (g === "cancelled") {
      p.cancelled_issues += 1;
      p.cancelled_estimate_points += pts;
    } else if (g === "started") {
      p.started_issues += 1;
      p.started_estimate_points += pts;
    } else if (g === "unstarted") {
      p.unstarted_issues += 1;
      p.unstarted_estimate_points += pts;
    } else {
      p.backlog_issues += 1;
      p.backlog_estimate_points += pts;
    }
    byCycle.set(cid, p);
  }
  return byCycle;
};

const cyclesOf = async (s: TScope, where: string, ...bindings: unknown[]) => {
  const list = await rows(s.copy, `SELECT * FROM cycles WHERE ${where} ORDER BY sort_order, created_at`, ...bindings);
  if (list.length === 0) return [];
  const [favs, progressMap] = await Promise.all([
    favoriteIds(s.copy),
    batchedProgressByCycle(
      s.copy,
      list.map((r) => String(r.id))
    ),
  ]);
  const day = today();
  return list.map((row) =>
    toCycle(row, {
      workspaceId: s.workspace.id,
      favorite: favs.has(String(row.id)),
      today: day,
      progress: progressMap.get(String(row.id)) ?? emptyProgress(),
    })
  );
};

/** A cycle's detail: its card plus the burn-down and breakdowns, by count and by estimate. */
const cycleById = async (context: TEdgeContext, s: TScope, cycleId: string) => {
  const row = await one(s.copy, "SELECT * FROM cycles WHERE id = ?", cycleId);
  if (!row) return notFound("cycle");
  const items = await itemsIn(s.copy, "w.cycle_id = ?", cycleId);
  return {
    ...(await cycleView(s, row)),
    distribution: await distributionOf(context, s, items, row.start_date, row.end_date, "issues"),
    estimate_distribution: await distributionOf(context, s, items, row.start_date, row.end_date, "points"),
  };
};

const P = "/api/workspaces/:slug/projects/:projectId";

route("GET", "/api/workspaces/:slug/cycles", async (_r, context, { slug }) =>
  cyclesOf(await scope(context, slug!), "archived_at IS NULL")
);
route("GET", `${P}/cycles`, async (_r, context, { slug, projectId }) =>
  cyclesOf(await scope(context, slug!), "project_id = ? AND archived_at IS NULL", projectId)
);
route("GET", `${P}/archived-cycles`, async (_r, context, { slug, projectId }) =>
  cyclesOf(await scope(context, slug!), "project_id = ? AND archived_at IS NOT NULL", projectId)
);
route("GET", `${P}/cycles/:cycleId`, async (_r, context, { slug, cycleId }) =>
  cycleById(context, await scope(context, slug!), cycleId!)
);
route("GET", `${P}/archived-cycles/:cycleId`, async (_r, context, { slug, cycleId }) =>
  cycleById(context, await scope(context, slug!), cycleId!)
);
route("GET", `${P}/cycles/:cycleId/progress`, async (_r, context, { slug, cycleId }) => {
  const s = await scope(context, slug!);
  return progressOf(await itemsIn(s.copy, "w.cycle_id = ?", cycleId));
});
route("GET", `${P}/cycles/:cycleId/analytics`, async (request, context, { slug, cycleId }) => {
  const s = await scope(context, slug!);
  const row = await one(s.copy, "SELECT * FROM cycles WHERE id = ?", cycleId);
  if (!row) return notFound("cycle");
  const type = request.params.type === "points" ? "points" : "issues";
  return distributionOf(
    context,
    s,
    await itemsIn(s.copy, "w.cycle_id = ?", cycleId),
    row.start_date,
    row.end_date,
    type
  );
});

route("POST", `${P}/cycles`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const id = context.newId();
  const fields = normaliseDates(
    fieldsFor(request.body, CYCLE_FIELDS, ["project_id", "logo_props", "timezone", "owned_by_id"])
  );
  await write(context, s.copy, "cycle", "create", id, { ...fields, project_id: projectId });
  return cycleById(context, s, id);
});

const updateCycle = async (context: TEdgeContext, slug: string, cycleId: string, body: unknown) => {
  const s = await scope(context, slug);
  const fields = normaliseDates(
    fieldsFor(body, CYCLE_FIELDS, ["project_id", "logo_props", "timezone", "id", "workspace_id"])
  );
  if (Object.keys(fields).length > 0) await write(context, s.copy, "cycle", "update", cycleId, fields);
  return cycleById(context, s, cycleId);
};
route("PATCH", `${P}/cycles/:cycleId`, (request, context, params) =>
  updateCycle(context, params.slug!, params.cycleId!, request.body)
);
route("DELETE", `${P}/cycles/:cycleId`, async (_r, context, { slug, cycleId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "cycle", "delete", cycleId!);
  return null;
});

route("POST", `${P}/cycles/:cycleId/archive`, async (_r, context, { slug, cycleId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "cycle", "update", cycleId!, { archived_at: Math.floor(Date.now() / 1000) });
  const cycle = await cycleById(context, s, cycleId!);
  return { archived_at: cycle.archived_at };
});
route("DELETE", `${P}/cycles/:cycleId/archive`, async (_r, context, { slug, cycleId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "cycle", "update", cycleId!, { archived_at: null });
  return null;
});

// Overlapping dates are allowed on edge; the check only validates the order of the dates.
route("POST", `${P}/cycles/date-check`, (request) => {
  const body = bodyOf(request.body);
  const start = String(body.start_date ?? "").slice(0, 10);
  const end = String(body.end_date ?? "").slice(0, 10);
  return { status: !start || !end || start <= end };
});

route("GET", `${P}/cycles/:cycleId/cycle-issues`, async (request, context, { slug, projectId, cycleId }) => {
  const s = await scope(context, slug!);
  const items = (await workItemsOf(s.copy, projectId!)).filter((item) => item.cycle_id === cycleId);
  return queryWorkItems(items, request.params);
});

/** Updates work items one by one; the server checks each (permissions, completed cycles). */
const updateItems = async (
  context: TEdgeContext,
  copy: ILocalCopy,
  itemIds: string[],
  fields: (row: TRow) => Record<string, unknown> | null
) => {
  for (const itemId of itemIds) {
    // oxlint-disable-next-line no-await-in-loop -- each work item is its own checked operation
    const row = await one(copy, "SELECT * FROM work_items WHERE id = ?", itemId);
    if (!row) continue;
    const change = fields(row);
    // oxlint-disable-next-line no-await-in-loop -- see above
    if (change) await write(context, copy, "work_item", "update", itemId, change);
  }
};

const idsFrom = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

route("POST", `${P}/cycles/:cycleId/cycle-issues`, async (request, context, { slug, cycleId }) => {
  const s = await scope(context, slug!);
  const issues = idsFrom(bodyOf(request.body).issues);
  if (issues.length === 0) throw new EdgeHttpError(400, { error: "Issues are required" });
  await updateItems(context, s.copy, issues, (row) => (row.cycle_id === cycleId ? null : { cycle_id: cycleId }));
  return { message: "success" };
});
route("DELETE", `${P}/cycles/:cycleId/cycle-issues/:issueId`, async (_r, context, { slug, cycleId, issueId }) => {
  const s = await scope(context, slug!);
  await updateItems(context, s.copy, [issueId!], (row) => (row.cycle_id === cycleId ? { cycle_id: null } : null));
  return null;
});

// Moves the unfinished work items to another cycle (the finished ones stay).
route("POST", `${P}/cycles/:cycleId/transfer-issues`, async (request, context, { slug, cycleId }) => {
  const s = await scope(context, slug!);
  const target = String(bodyOf(request.body).new_cycle_id ?? "");
  if (!target) throw new EdgeHttpError(400, { error: "new_cycle_id is required" });
  const unfinished = (await itemsIn(s.copy, "w.cycle_id = ?", cycleId))
    .filter((item) => item.state__group !== "completed" && item.state__group !== "cancelled")
    .map((item) => item.id);
  await updateItems(context, s.copy, unfinished, () => ({ cycle_id: target }));
  return { message: "Success" };
});

// Modules

const moduleView = async (s: TScope, row: TRow) =>
  toModule(row, {
    workspaceId: s.workspace.id,
    favorite: (await favoriteIds(s.copy)).has(String(row.id)),
    progress: progressOf(
      await itemsIn(s.copy, "EXISTS (SELECT 1 FROM json_each(w.module_ids) WHERE value = ?)", row.id)
    ),
  });

const batchedProgressByModule = async (copy: ILocalCopy, moduleIds: Set<string>) => {
  const byModule = new Map<string, TProgress>();
  if (moduleIds.size === 0) return byModule;
  const rowsList = await rows(
    copy,
    `SELECT w.module_ids AS module_ids, s.state_group AS state_group, ep.value AS estimate_value
     FROM work_items w
     LEFT JOIN states s ON s.id = w.state_id
     LEFT JOIN estimate_points ep ON ep.id = w.estimate_point
     WHERE w.module_ids <> '[]' AND ${OUT_OF_INTAKE}`
  );
  for (const r of rowsList) {
    let mids: unknown[];
    try {
      mids = JSON.parse(String(r.module_ids ?? "[]")) as unknown[];
    } catch {
      continue;
    }
    if (!Array.isArray(mids) || mids.length === 0) continue;
    const pts = parseEstimate(r.estimate_value);
    const g = String(r.state_group ?? "");
    for (const rawId of mids) {
      const mid = String(rawId);
      if (!moduleIds.has(mid)) continue;
      const p = byModule.get(mid) ?? emptyProgress();
      p.total_issues += 1;
      p.total_estimate_points += pts;
      if (g === "completed") {
        p.completed_issues += 1;
        p.completed_estimate_points += pts;
      } else if (g === "cancelled") {
        p.cancelled_issues += 1;
        p.cancelled_estimate_points += pts;
      } else if (g === "started") {
        p.started_issues += 1;
        p.started_estimate_points += pts;
      } else if (g === "unstarted") {
        p.unstarted_issues += 1;
        p.unstarted_estimate_points += pts;
      } else {
        p.backlog_issues += 1;
        p.backlog_estimate_points += pts;
      }
      byModule.set(mid, p);
    }
  }
  return byModule;
};

const modulesOf = async (s: TScope, where: string, ...bindings: unknown[]) => {
  const list = await rows(s.copy, `SELECT * FROM modules WHERE ${where} ORDER BY sort_order, created_at`, ...bindings);
  if (list.length === 0) return [];
  const moduleIds = new Set(list.map((r) => String(r.id)));
  const [favs, progressMap] = await Promise.all([favoriteIds(s.copy), batchedProgressByModule(s.copy, moduleIds)]);
  return list.map((row) =>
    toModule(row, {
      workspaceId: s.workspace.id,
      favorite: favs.has(String(row.id)),
      progress: progressMap.get(String(row.id)) ?? emptyProgress(),
    })
  );
};

/** A module's detail: its card plus the burn-down and breakdowns, by count and by estimate. */
const moduleById = async (context: TEdgeContext, s: TScope, moduleId: string) => {
  const row = await one(s.copy, "SELECT * FROM modules WHERE id = ?", moduleId);
  if (!row) return notFound("module");
  const items = await itemsIn(s.copy, "EXISTS (SELECT 1 FROM json_each(w.module_ids) WHERE value = ?)", moduleId);
  return {
    ...(await moduleView(s, row)),
    distribution: await distributionOf(context, s, items, row.start_date, row.target_date, "issues"),
    estimate_distribution: await distributionOf(context, s, items, row.start_date, row.target_date, "points"),
  };
};

route("GET", "/api/workspaces/:slug/modules", async (_r, context, { slug }) =>
  modulesOf(await scope(context, slug!), "archived_at IS NULL")
);
route("GET", `${P}/modules`, async (_r, context, { slug, projectId }) =>
  modulesOf(await scope(context, slug!), "project_id = ? AND archived_at IS NULL", projectId)
);
route("GET", `${P}/archived-modules`, async (_r, context, { slug, projectId }) =>
  modulesOf(await scope(context, slug!), "project_id = ? AND archived_at IS NOT NULL", projectId)
);
route("GET", `${P}/modules/:moduleId`, async (_r, context, { slug, moduleId }) =>
  moduleById(context, await scope(context, slug!), moduleId!)
);
route("GET", `${P}/archived-modules/:moduleId`, async (_r, context, { slug, moduleId }) =>
  moduleById(context, await scope(context, slug!), moduleId!)
);

const MODULE_IGNORED = [
  "project_id",
  "logo_props",
  "id",
  "workspace_id",
  "description_html",
  "description_text",
  "link_module",
];

route("POST", `${P}/modules`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const id = context.newId();
  const fields = normaliseDates(fieldsFor(request.body, MODULE_FIELDS, MODULE_IGNORED));
  await write(context, s.copy, "module", "create", id, { ...fields, project_id: projectId });
  return moduleById(context, s, id);
});

const updateModule = async (context: TEdgeContext, slug: string, moduleId: string, body: unknown) => {
  const s = await scope(context, slug);
  const fields = normaliseDates(fieldsFor(body, MODULE_FIELDS, MODULE_IGNORED));
  if (Object.keys(fields).length > 0) await write(context, s.copy, "module", "update", moduleId, fields);
  return moduleById(context, s, moduleId);
};
route("PATCH", `${P}/modules/:moduleId`, (request, context, params) =>
  updateModule(context, params.slug!, params.moduleId!, request.body)
);
route("PUT", `${P}/modules/:moduleId`, (request, context, params) =>
  updateModule(context, params.slug!, params.moduleId!, request.body)
);
route("DELETE", `${P}/modules/:moduleId`, async (_r, context, { slug, moduleId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "module", "delete", moduleId!);
  return null;
});

route("POST", `${P}/modules/:moduleId/archive`, async (_r, context, { slug, moduleId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "module", "update", moduleId!, { archived_at: Math.floor(Date.now() / 1000) });
  return { archived_at: (await moduleById(context, s, moduleId!)).archived_at };
});
route("DELETE", `${P}/modules/:moduleId/archive`, async (_r, context, { slug, moduleId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "module", "update", moduleId!, { archived_at: null });
  return null;
});

// Module links
// Kept on the module itself (modules.links, apps/edge workspace schema v32); the server checks
// each address and who may change the module.

type TStoredLink = { id: string; title: string; url: string; created_by: string; created_at: number };
const LINKS = `${P}/modules/:moduleId/module-links`;

const storedLinks = async (s: TScope, moduleId: string): Promise<TStoredLink[]> => {
  const row = await one(s.copy, "SELECT id, links FROM modules WHERE id = ?", moduleId);
  if (!row) return notFound("module");
  return moduleLinksOf(row).map((link) => ({
    id: link.id,
    title: link.title,
    url: link.url,
    created_by: link.created_by,
    created_at: Math.floor(Date.parse(link.created_at) / 1000),
  }));
};

const saveLinks = async (context: TEdgeContext, s: TScope, moduleId: string, links: TStoredLink[]) => {
  await write(context, s.copy, "module", "update", moduleId, { links });
  return moduleLinksOf({ id: moduleId, links: JSON.stringify(links) });
};

const linkInput = (body: unknown) => {
  const input = bodyOf(body);
  const url = typeof input.url === "string" ? input.url.trim() : "";
  if (!/^https?:\/\/\S+$/i.test(url))
    throw new EdgeHttpError(400, { url: ["Enter a web address starting with http:// or https://"] });
  return { url, title: typeof input.title === "string" ? input.title.trim().slice(0, 255) : "" };
};

route("POST", LINKS, async (request, context, { slug, moduleId }) => {
  const s = await scope(context, slug!);
  const links = await storedLinks(s, moduleId!);
  const link = {
    id: context.newId(),
    ...linkInput(request.body),
    created_by: s.me.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  return (await saveLinks(context, s, moduleId!, [...links, link])).at(-1)!;
});

route("PATCH", `${LINKS}/:linkId`, async (request, context, { slug, moduleId, linkId }) => {
  const s = await scope(context, slug!);
  const links = await storedLinks(s, moduleId!);
  const index = links.findIndex((link) => link.id === linkId);
  if (index < 0) return notFound("link");
  links[index] = {
    ...links[index]!,
    ...linkInput({ url: links[index]!.url, title: links[index]!.title, ...bodyOf(request.body) }),
  };
  return (await saveLinks(context, s, moduleId!, links))[index]!;
});

route("DELETE", `${LINKS}/:linkId`, async (_r, context, { slug, moduleId, linkId }) => {
  const s = await scope(context, slug!);
  const links = await storedLinks(s, moduleId!);
  if (!links.some((link) => link.id === linkId)) return notFound("link");
  await saveLinks(
    context,
    s,
    moduleId!,
    links.filter((link) => link.id !== linkId)
  );
  return null;
});

const moduleIdsOf = (row: TRow) => {
  try {
    const parsed: unknown = JSON.parse(String(row.module_ids ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

route("GET", `${P}/modules/:moduleId/issues`, async (request, context, { slug, projectId, moduleId }) => {
  const s = await scope(context, slug!);
  const items = (await workItemsOf(s.copy, projectId!)).filter((item) => item.module_ids.includes(moduleId!));
  return queryWorkItems(items, request.params);
});

route("POST", `${P}/modules/:moduleId/issues`, async (request, context, { slug, moduleId }) => {
  const s = await scope(context, slug!);
  await updateItems(context, s.copy, idsFrom(bodyOf(request.body).issues), (row) => {
    const current = moduleIdsOf(row);
    return current.includes(moduleId!) ? null : { module_ids: [...current, moduleId] };
  });
  return { message: "success" };
});

route("POST", `${P}/issues/:issueId/modules`, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const added = idsFrom(body.modules);
  const removed = new Set(idsFrom(body.removed_modules));
  await updateItems(context, s.copy, [issueId!], (row) => {
    const current = moduleIdsOf(row);
    const next = [...new Set([...current, ...added])].filter((id) => !removed.has(id));
    return next.length === current.length && next.every((id) => current.includes(id)) ? null : { module_ids: next };
  });
  return { message: "success" };
});

route("DELETE", `${P}/modules/:moduleId/issues/:issueId`, async (_r, context, { slug, moduleId, issueId }) => {
  const s = await scope(context, slug!);
  await updateItems(context, s.copy, [issueId!], (row) => {
    const current = moduleIdsOf(row);
    return current.includes(moduleId!) ? { module_ids: current.filter((id) => id !== moduleId) } : null;
  });
  return null;
});

// Per-user view settings for a cycle or module live in this browser, like the project's.
for (const kind of ["cycles", "modules"] as const) {
  const path = `${P}/${kind}/:entityId/user-properties`;
  const key = (params: Record<string, string>) => `props:${params.slug}:${kind}:${params.entityId}`;
  const empty = { filters: {}, rich_filters: {}, display_filters: {}, display_properties: {} };
  route("GET", path, (_r, context, params) => ({ ...empty, ...context.prefs.get<object>(key(params)) }));
  route("PATCH", path, (request, context, params) => {
    const next = { ...empty, ...context.prefs.get<object>(key(params)), ...bodyOf(request.body) };
    context.prefs.set(key(params), next);
    return next;
  });
}
