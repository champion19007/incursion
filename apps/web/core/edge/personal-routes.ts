/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// A person's own things on the edge backend: home-screen quick links, stickies and work item
// drafts, kept on the server per person (IEdgeApi.userData) so they follow them across devices;
// and Recents, worked out from the synced copy. Shapes follow Plane's server
// (apps/api/plane/app/views/workspace/{quick_link,sticky,draft,recent_visit}.py).

import type { TRow } from "@plane/edge-sync";
import { iso } from "./planning-tools";
import { queryWorkItems } from "./issue-query";
import { match, route, rows, type TEdgeContext } from "./router";
import { scope, workItemsOf, type TScope } from "./routes";
import { EdgeHttpError } from "./session";
import { xlsxWorkbook } from "./xlsx";

const LIMIT = { "quick-links": 50, stickies: 200, drafts: 200, views: 100, exports: 20 } as const;
type TKind = keyof typeof LIMIT;
type TItem = Record<string, unknown> & { id: string };

const bodyOf = (body: unknown): Record<string, unknown> =>
  body && typeof body === "object" ? (body as Record<string, unknown>) : {};

const keyOf = (kind: TKind, s: TScope) => `${kind}:${s.workspace.id}`;

const load = async (context: TEdgeContext, kind: TKind, s: TScope): Promise<TItem[]> => {
  const text = await context.api.userData(keyOf(kind, s));
  try {
    return text ? (JSON.parse(text) as TItem[]) : [];
  } catch {
    return [];
  }
};

// ponytail: read, change, write back; two tabs saving at the same moment can lose one change.
// Fine for one person's own things; a per-item store if that ever bites.
const save = (context: TEdgeContext, kind: TKind, s: TScope, items: TItem[]) =>
  context.api.setUserData(keyOf(kind, s), JSON.stringify(items));

const notFound = () => new EdgeHttpError(404, { error: "Not found." });

/** List, create, update and delete for one kind of personal item. */
const crud = (
  kind: TKind,
  base: string,
  make: (input: Record<string, unknown>, s: TScope, items: TItem[]) => TItem
) => {
  route("POST", base, async (request, context, { slug }) => {
    const s = await scope(context, slug!);
    const items = await load(context, kind, s);
    if (items.length >= LIMIT[kind]) throw new EdgeHttpError(400, { error: `At most ${LIMIT[kind]} ${kind}.` });
    const item = make(bodyOf(request.body), s, items);
    await save(context, kind, s, [...items, item]);
    return item;
  });
  route("GET", `${base}/:id`, async (_r, context, { slug, id }) => {
    const s = await scope(context, slug!);
    const item = (await load(context, kind, s)).find((i) => i.id === id);
    if (!item) throw notFound();
    return item;
  });
  route("PATCH", `${base}/:id`, async (request, context, { slug, id }) => {
    const s = await scope(context, slug!);
    const items = await load(context, kind, s);
    const index = items.findIndex((i) => i.id === id);
    if (index < 0) throw notFound();
    const input = bodyOf(request.body);
    // id, owner and dates stay the server's.
    for (const field of ["id", "created_by", "created_by_id", "created_at", "workspace", "workspace_slug"])
      delete input[field];
    const updated = { ...items[index]!, ...input, updated_at: new Date().toISOString() };
    items[index] = updated;
    await save(context, kind, s, items);
    return updated;
  });
  route("DELETE", `${base}/:id`, async (_r, context, { slug, id }) => {
    const s = await scope(context, slug!);
    const items = await load(context, kind, s);
    if (!items.some((i) => i.id === id)) throw notFound();
    await save(
      context,
      kind,
      s,
      items.filter((i) => i.id !== id)
    );
    return null;
  });
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

// ---------------------------------------------------------------- quick links

const QUICK_LINKS = "/api/workspaces/:slug/quick-links";

route("GET", QUICK_LINKS, async (_r, context, { slug }) => load(context, "quick-links", await scope(context, slug!)));

crud("quick-links", QUICK_LINKS, (input, s) => {
  const url = text(input.url, 2000).trim();
  if (!/^https?:\/\/\S+$/i.test(url))
    throw new EdgeHttpError(400, { url: ["Enter a web address starting with http:// or https://"] });
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    url,
    title: text(input.title, 255),
    metadata: {},
    created_by_id: s.me.id,
    workspace_slug: s.workspace.slug,
    created_at: now,
    updated_at: now,
  };
});

// ---------------------------------------------------------------- stickies

const STICKIES = "/api/workspaces/:slug/stickies";

route("GET", STICKIES, async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const query = (request.params.query ?? "").toLowerCase();
  const all = (await load(context, "stickies", s))
    .filter(
      (sticky) =>
        !query || `${String(sticky.name ?? "")} ${String(sticky.description_html ?? "")}`.toLowerCase().includes(query)
    )
    // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted needs ES2023
    .sort((a, b) => Number(b.sort_order ?? 0) - Number(a.sort_order ?? 0));
  return {
    results: all,
    total_pages: 1,
    total_count: all.length,
    total_results: all.length,
    count: all.length,
    next_cursor: undefined,
    prev_cursor: undefined,
    next_page_results: false,
    prev_page_results: false,
  };
});

crud("stickies", STICKIES, (input, s, items) => {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    name: text(input.name, 255),
    description_html: text(input.description_html, 20_000) || "<p></p>",
    background_color: typeof input.background_color === "string" ? input.background_color.slice(0, 40) : null,
    logo_props: input.logo_props && typeof input.logo_props === "object" ? input.logo_props : {},
    sort_order: items.reduce((max, i) => Math.max(max, Number(i.sort_order ?? 0)), 0) + 10_000,
    workspace: s.workspace.id,
    created_by: s.me.id,
    created_at: now,
    updated_at: now,
  };
});

// ---------------------------------------------------------------- drafts

const DRAFTS = "/api/workspaces/:slug/draft-issues";
const DRAFT_FIELDS = [
  "name",
  "description_html",
  "project_id",
  "state_id",
  "priority",
  "assignee_ids",
  "label_ids",
  "module_ids",
  "cycle_id",
  "parent_id",
  "start_date",
  "target_date",
  "estimate_point",
  "type_id",
] as const;

const draftPage = (results: TItem[]) => ({
  next_cursor: undefined,
  prev_cursor: undefined,
  next_page_results: false,
  prev_page_results: false,
  total_pages: 1,
  count: results.length,
  total_count: results.length,
  total_results: results.length,
  results,
  extra_stats: undefined,
  grouped_by: undefined,
  sub_grouped_by: undefined,
});

route("GET", DRAFTS, async (_r, context, { slug }) => {
  const drafts = await load(context, "drafts", await scope(context, slug!));
  // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted needs ES2023
  return draftPage(drafts.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))));
});

crud("drafts", DRAFTS, (input, s) => {
  const now = new Date().toISOString();
  const draft: TItem = {
    id: crypto.randomUUID(),
    created_by: s.me.id,
    workspace: s.workspace.id,
    created_at: now,
    updated_at: now,
  };
  for (const field of DRAFT_FIELDS) if (input[field] !== undefined) draft[field] = input[field];
  draft.name = text(draft.name, 255);
  return draft;
});

/** Turns a draft into a real work item in its project (through the usual create route), then drops it. */
route("POST", "/api/workspaces/:slug/draft-to-issue/:id", async (request, context, { slug, id }) => {
  const s = await scope(context, slug!);
  const drafts = await load(context, "drafts", s);
  const draft = drafts.find((d) => d.id === id);
  if (!draft) throw notFound();
  const fields: Record<string, unknown> = {};
  for (const field of DRAFT_FIELDS) if (draft[field] !== undefined) fields[field] = draft[field];
  Object.assign(fields, bodyOf(request.body));
  const projectId = typeof fields.project_id === "string" ? fields.project_id : "";
  if (!projectId) throw new EdgeHttpError(400, { error: "Choose a project for this draft first." });
  const path = `/api/workspaces/${s.workspace.slug}/projects/${projectId}/issues`;
  const found = match("POST", path);
  if (!found) throw new EdgeHttpError(500, { error: "Work item creation is not available." });
  const created = await found.handler({ method: "POST", path, params: {}, body: fields }, context, found.params);
  await save(
    context,
    "drafts",
    s,
    drafts.filter((d) => d.id !== id)
  );
  return created;
});

// ---------------------------------------------------------------- workspace views

// Saved views across every project (Views in the sidebar). Kept per person, so each view is its
// owner's alone (Plane's "private"); the filters run on the synced copy like All work items.
// ponytail: personal only; shared workspace views need a synced table.
const VIEWS = "/api/workspaces/:slug/views";
const objectOf = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

route("GET", VIEWS, async (_r, context, { slug }) => load(context, "views", await scope(context, slug!)));

crud("views", VIEWS, (input, s) => {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    name: text(input.name, 255).trim() || "Untitled view",
    description: text(input.description, 2000),
    access: 0,
    rich_filters: objectOf(input.rich_filters),
    display_filters: objectOf(input.display_filters),
    display_properties: objectOf(input.display_properties),
    query: {},
    query_data: {},
    project: "",
    workspace: s.workspace.id,
    is_locked: false,
    is_favorite: false,
    owned_by: s.me.id,
    created_by: s.me.id,
    updated_by: s.me.id,
    created_at: now,
    updated_at: now,
  };
});

// ---------------------------------------------------------------- exports

// Settings > Exports: the work items this person can see, built in the browser from the synced
// copy and downloaded at once. The server keeps only a short history; the file itself lives in
// this tab, so after a reload an old export shows as expired and is simply run again.
const EXPORTS = "/api/workspaces/:slug/export-issues";
const files = new Map<string, string>();

const COLUMNS = [
  ["ID", "id"],
  ["Project", "project"],
  ["Name", "name"],
  ["State", "state"],
  ["Priority", "priority"],
  ["Assignees", "assignees"],
  ["Labels", "labels"],
  ["Start date", "start_date"],
  ["Due date", "target_date"],
  ["Created by", "created_by"],
  ["Created at", "created_at"],
  ["Updated at", "updated_at"],
] as const;

/** One CSV cell. Text a spreadsheet would run as a formula gets a leading apostrophe. */
export const csvCell = (value: unknown) => {
  let cell = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
};

const nameOf = (map: Map<string, TRow>, id: unknown) => String(map.get(String(id))?.name ?? "");

/** The export's rows: the chosen projects (all of them when none are chosen), filtered like a view. */
const exportRows = async (context: TEdgeContext, s: TScope, projectIds: string[], richFilters: unknown) => {
  const lookup = async (query: string) =>
    new Map((await rows(s.copy, query)).map((row) => [String(row.id), row] as const));
  const [projects, states, labels, members] = await Promise.all([
    lookup("SELECT id, name, identifier FROM projects WHERE archived_at IS NULL"),
    lookup("SELECT id, name FROM states"),
    lookup("SELECT id, name FROM labels"),
    context.api.members(s.workspace.slug),
  ]);
  const people = new Map<string, TRow>(members.map((m) => [m.userId, { name: m.displayName }]));
  const filters = richFilters && typeof richFilters === "object" ? JSON.stringify(richFilters) : undefined;
  const out: Record<string, unknown>[] = [];
  for (const projectId of projectIds.length > 0 ? projectIds : [...projects.keys()]) {
    const project = projects.get(projectId);
    if (!project) continue;
    // oxlint-disable-next-line no-await-in-loop -- one project at a time keeps memory flat
    const all = await workItemsOf(s.copy, projectId);
    const items = (filters ? queryWorkItems(all, { filters }).results : all) as typeof all;
    for (const item of items)
      out.push({
        id: `${String(project.identifier)}-${item.sequence_id}`,
        project: project.name,
        name: item.name,
        state: nameOf(states, item.state_id),
        priority: item.priority,
        assignees: item.assignee_ids.map((id) => nameOf(people, id)).join(", "),
        labels: item.label_ids.map((id) => nameOf(labels, id)).join(", "),
        start_date: item.start_date ?? "",
        target_date: item.target_date ?? "",
        created_by: nameOf(people, item.created_by),
        created_at: item.created_at,
        updated_at: item.updated_at,
      });
  }
  return out;
};

/** The export file: CSV, Excel (.xlsx) or JSON. */
export const exportFile = async (context: TEdgeContext, s: TScope, input: Record<string, unknown>) => {
  const provider = input.provider;
  if (provider !== "csv" && provider !== "json" && provider !== "xlsx")
    throw new EdgeHttpError(400, { error: "Choose CSV, Excel or JSON." });
  const projectIds = Array.isArray(input.project) ? input.project.map(String) : [];
  const data = await exportRows(context, s, projectIds, input.rich_filters);
  const table = [COLUMNS.map(([title]) => title), ...data.map((row) => COLUMNS.map(([, key]) => row[key]))];
  const body: string | Uint8Array =
    provider === "json"
      ? JSON.stringify(data, null, 2)
      : provider === "xlsx"
        ? xlsxWorkbook(table)
        : table.map((line) => line.map(csvCell).join(",")).join("\r\n");
  const date = new Date().toISOString().slice(0, 10);
  return { provider, body, name: `${s.workspace.slug}-work-items-${date}.${provider}` };
};

route("POST", EXPORTS, async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const input = bodyOf(request.body);
  const file = await exportFile(context, s, input);
  const id = crypto.randomUUID();
  // Start the download (not in tests, which have no page).
  if (typeof document !== "undefined") {
    const type =
      file.provider === "json"
        ? "application/json"
        : file.provider === "xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "text/csv;charset=utf-8";
    // The byte-order mark makes Excel read the CSV as UTF-8.
    const url = URL.createObjectURL(new Blob([file.provider === "csv" ? `﻿${file.body}` : file.body], { type }));
    files.set(id, url);
    const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
    link.click();
  }
  const now = new Date().toISOString();
  const entry: TItem = {
    id,
    created_at: now,
    updated_at: now,
    project: Array.isArray(input.project) ? input.project.map(String) : [],
    provider: file.provider,
    status: "completed",
    url: "",
    token: "",
    created_by: s.me.id,
    updated_by: s.me.id,
    initiated_by_detail: { id: s.me.id, display_name: s.me.displayName, email: s.me.email, avatar_url: "" },
  };
  // The newest 20 are kept.
  await save(context, "exports", s, [entry, ...(await load(context, "exports", s))].slice(0, LIMIT.exports));
  return entry;
});

route("GET", EXPORTS, async (_r, context, { slug }) => {
  const results = await load(context, "exports", await scope(context, slug!));
  for (const entry of results) {
    entry.url = files.get(entry.id) ?? "";
    entry.status = entry.url ? "completed" : "expired";
  }
  return {
    count: results.length,
    extra_stats: null,
    next_cursor: "",
    next_page_results: false,
    prev_cursor: "",
    prev_page_results: false,
    results,
    total_pages: 1,
  };
});

// ---------------------------------------------------------------- recents

/**
 * Recents: what this person last worked on, from the synced copy (work items they changed, the
 * projects those are in, and docs they own), newest first. Plane records page visits instead; this
 * needs no extra writes.
 */
route("GET", "/api/workspaces/:slug/recent-visits", async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const wanted = request.params.entity_name;
  const out: {
    id: string;
    entity_name: string;
    entity_identifier: string;
    visited_at: string;
    entity_data: unknown;
    at: number;
  }[] = [];

  if (!wanted || wanted === "issue" || wanted === "project") {
    const touched = await rows(
      s.copy,
      `SELECT w.id, w.name, w.state_id, w.priority, w.assignee_ids, w.sequence_id, w.project_id,
              p.identifier, p.name AS project_name, max(a.created_at) AS at
       FROM work_item_activities a JOIN work_items w ON w.id = a.work_item_id JOIN projects p ON p.id = w.project_id
       WHERE a.actor_id = ? AND w.archived_at IS NULL AND p.archived_at IS NULL
       GROUP BY w.id ORDER BY at DESC LIMIT 20`,
      s.me.id
    );
    if (!wanted || wanted === "issue") {
      for (const row of touched) {
        out.push({
          id: `issue-${String(row.id)}`,
          entity_name: "issue",
          entity_identifier: String(row.id),
          visited_at: iso(row.at)!,
          at: Number(row.at),
          entity_data: {
            id: String(row.id),
            name: String(row.name),
            state: String(row.state_id),
            priority: String(row.priority),
            assignees: parseIds(row.assignee_ids),
            type: null,
            sequence_id: Number(row.sequence_id),
            project_id: String(row.project_id),
            project_identifier: String(row.identifier),
            is_epic: false,
          },
        });
      }
    }
    if (!wanted || wanted === "project") {
      const seen = new Set<string>();
      for (const row of touched) {
        const projectId = String(row.project_id);
        if (seen.has(projectId)) continue;
        seen.add(projectId);
        out.push({
          id: `project-${projectId}`,
          entity_name: "project",
          entity_identifier: projectId,
          visited_at: iso(row.at)!,
          at: Number(row.at),
          entity_data: {
            id: projectId,
            name: String(row.project_name),
            logo_props: {},
            project_members: [],
            identifier: String(row.identifier),
          },
        });
      }
    }
  }

  if (!wanted || wanted === "page") {
    const pages = await rows(
      s.copy,
      `SELECT pg.id, pg.name, pg.logo_props, pg.project_id, pg.owned_by, pg.updated_at, p.identifier FROM pages pg
       JOIN projects p ON p.id = pg.project_id
       WHERE pg.owned_by = ? AND pg.archived_at IS NULL ORDER BY pg.updated_at DESC LIMIT 10`,
      s.me.id
    );
    for (const row of pages) out.push(pageEntry(row));
  }

  return (
    out
      // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted needs ES2023
      .sort((a, b) => b.at - a.at)
      .slice(0, 20)
      .map(({ at: _at, ...entry }) => entry)
  );
});

const parseIds = (value: unknown) => {
  try {
    return JSON.parse(String(value ?? "[]")) as string[];
  } catch {
    return [];
  }
};

const pageEntry = (row: TRow) => {
  let logo: unknown = {};
  try {
    logo = JSON.parse(String(row.logo_props ?? "{}"));
  } catch {
    logo = {};
  }
  return {
    id: `page-${String(row.id)}`,
    entity_name: "page",
    entity_identifier: String(row.id),
    visited_at: iso(row.updated_at)!,
    at: Number(row.updated_at),
    entity_data: {
      id: String(row.id),
      name: String(row.name),
      logo_props: logo,
      project_id: String(row.project_id),
      owned_by: String(row.owned_by),
      project_identifier: String(row.identifier),
    },
  };
};
