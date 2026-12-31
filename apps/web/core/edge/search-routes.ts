/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Search on the edge backend (phase 3): FTS5 over the browser's copy (search-index.ts).

import type { TRow } from "@plane/edge-sync";
import type { ILocalCopy } from "./local-copy";
import { route, rows } from "./router";
import { scope } from "./scope";
import type { TSearchHit } from "./search-index";
import { loadOperatorContext, matchesSearchOperators, parseSearchOperators } from "./search-operators";

const byId = async (copy: ILocalCopy, table: string, ids: string[]) => {
  if (ids.length === 0) return new Map<string, TRow>();
  const found = await rows(copy, `SELECT * FROM ${table} WHERE id IN (${ids.map(() => "?").join(", ")})`, ...ids);
  return new Map(found.map((row) => [String(row.id), row]));
};

const moduleIdsOf = (row: TRow): string[] => {
  try {
    return JSON.parse(String(row.module_ids ?? "[]")) as string[];
  } catch {
    return [];
  }
};

const idsOf = (hits: TSearchHit[], kind: TSearchHit["kind"]) =>
  hits.filter((hit) => hit.kind === kind).map((hit) => hit.id);

/** The command palette and global search: projects, work items, docs, cycles, modules and views. */
route("GET", "/api/workspaces/:slug/search", async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const rawSearch = String(request.params.search ?? "");
  const inProject = request.params.workspace_search === "false" ? request.params.project_id : undefined;
  const parsed = parseSearchOperators(rawSearch);

  let workItems: TRow[];
  let projectIdsForLookup: string[];
  let hits: TSearchHit[] = [];

  if (!parsed.hasOperators) {
    hits = await s.copy.search(rawSearch, { limit: 100, ...(inProject ? { projectId: inProject } : {}) });
    const rawItems = await byId(s.copy, "work_items", idsOf(hits, "work_item"));
    workItems = idsOf(hits, "work_item")
      .map((id) => rawItems.get(id))
      .filter((row): row is TRow => !!row);
    projectIdsForLookup = [...new Set(hits.map((hit) => hit.project_id).filter((id): id is string => !!id))];
  } else {
    let candidates: TRow[];
    if (parsed.text) {
      const opHits = await s.copy.search(parsed.text, {
        kinds: ["work_item"],
        limit: 200,
        ...(inProject ? { projectId: inProject } : {}),
      });
      const byItemId = await byId(
        s.copy,
        "work_items",
        opHits.map((h) => h.id)
      );
      candidates = opHits.map((h) => byItemId.get(h.id)).filter((r): r is TRow => !!r);
    } else {
      candidates = await rows(
        s.copy,
        `SELECT * FROM work_items ${inProject ? "WHERE project_id = ?" : ""} ORDER BY updated_at DESC LIMIT 300`,
        ...(inProject ? [inProject] : [])
      );
    }
    const members = await context.api.members(slug!);
    const ctx = await loadOperatorContext(s.copy, s.me.id, members);
    workItems = candidates.filter((row) => matchesSearchOperators(row, parsed.operators, ctx)).slice(0, 100);
    projectIdsForLookup = [...new Set(workItems.map((w) => String(w.project_id)))];
  }

  const projects = await byId(s.copy, "projects", projectIdsForLookup);
  const identifier = (projectId: string | null) => String(projects.get(String(projectId))?.identifier ?? "");
  const named = async (kind: "cycle" | "module" | "view", table: string) => {
    const ids = idsOf(hits, kind);
    if (ids.length === 0) return [];
    const found = await byId(s.copy, table, ids);
    return ids
      .map((id) => found.get(id))
      .filter((row): row is TRow => !!row)
      .map((row) => ({
        id: String(row.id),
        name: String(row.name),
        project_id: String(row.project_id),
        project__identifier: identifier(String(row.project_id)),
        workspace__slug: slug,
      }));
  };
  const docs = await byId(s.copy, "pages", idsOf(hits, "page"));
  return {
    results: {
      workspace: [],
      project: idsOf(hits, "project")
        .map((id) => projects.get(id))
        .filter((row): row is TRow => !!row)
        .map((row) => ({
          id: String(row.id),
          name: String(row.name),
          identifier: String(row.identifier),
          workspace__slug: slug,
        })),
      issue: workItems.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        project_id: String(row.project_id),
        project__identifier: identifier(String(row.project_id)),
        sequence_id: Number(row.sequence_id),
        workspace__slug: slug,
        type_id: null,
      })),
      cycle: await named("cycle", "cycles"),
      module: await named("module", "modules"),
      issue_view: await named("view", "views"),
      page: idsOf(hits, "page")
        .map((id) => docs.get(id))
        .filter((row): row is TRow => !!row)
        .map((row) => ({
          id: String(row.id),
          name: String(row.name) || "Untitled",
          project_ids: row.project_id ? [String(row.project_id)] : [],
          project__identifiers: row.project_id ? [identifier(String(row.project_id))] : [],
          workspace__slug: slug,
        })),
    },
  };
});

/**
 * Work items to pick from (parent, sub-item, cycle or module pickers), with Django's exclusions
 * (search/issue.py). An empty search lists recent work items.
 */
route(
  "GET",
  "/api/workspaces/:slug/projects/:projectId/search-issues",
  async (request, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const p = request.params;
    const text = String(p.search ?? "");
    const scopeProject = p.workspace_search === "true" ? undefined : projectId;
    const parsed = parseSearchOperators(text);
    const searchText = parsed.hasOperators ? parsed.text : text.trim();
    const hits = searchText
      ? (
          await s.copy.search(searchText, {
            kinds: ["work_item"],
            limit: 150,
            ...(scopeProject ? { projectId: scopeProject } : {}),
          })
        ).map((hit) => hit.id)
      : null;
    const candidates = hits
      ? [...(await byId(s.copy, "work_items", hits)).values()]
      : await rows(
          s.copy,
          `SELECT * FROM work_items ${scopeProject ? "WHERE project_id = ?" : ""} ORDER BY updated_at DESC LIMIT 200`,
          ...(scopeProject ? [scopeProject] : [])
        );

    const operatorCtx = parsed.hasOperators
      ? await loadOperatorContext(s.copy, s.me.id, await context.api.members(slug!))
      : null;

    const issueId = p.issue_id;
    const issue = issueId ? (await byId(s.copy, "work_items", [issueId])).get(issueId) : undefined;
    // Relating: not the item itself, nor anything already related to it either way (Django's
    // filter_issues_excluding_related_issues).
    const related =
      p.issue_relation === "true" && issue
        ? new Set(
            (
              await rows(
                s.copy,
                "SELECT work_item_id, related_id FROM work_item_relations WHERE work_item_id = ? OR related_id = ?",
                issue.id,
                issue.id
              )
            ).flatMap((row) => [String(row.work_item_id), String(row.related_id)])
          ).add(String(issue.id))
        : null;
    const keep = candidates.filter((row) => {
      if (!parsed.includesArchived && row.archived_at !== null && row.archived_at !== undefined) return false;
      if (operatorCtx && !matchesSearchOperators(row, parsed.operators, operatorCtx)) return false;
      if (related?.has(String(row.id))) return false;
      if (p.parent === "true" && issue) {
        // Not itself, not its current parent, not its own children.
        if (row.id === issue.id || row.id === issue.parent_id || row.parent_id === issue.id) return false;
      }
      if (p.sub_issue === "true" && issue) {
        if (row.id === issue.id || row.parent_id !== null || row.id === issue.parent_id) return false;
      }
      if (p.cycle === "true" && row.cycle_id) return false;
      if (p.module && moduleIdsOf(row).includes(p.module)) return false;
      if (p.target_date === "none" && row.target_date) return false;
      return true;
    });

    const projects = await byId(s.copy, "projects", [...new Set(keep.map((row) => String(row.project_id)))]);
    const states = await byId(s.copy, "states", [...new Set(keep.map((row) => String(row.state_id)))]);
    return keep.map((row) => {
      const project = projects.get(String(row.project_id));
      const state = states.get(String(row.state_id));
      return {
        id: String(row.id),
        name: String(row.name),
        project_id: String(row.project_id),
        project__identifier: String(project?.identifier ?? ""),
        project__name: String(project?.name ?? ""),
        sequence_id: Number(row.sequence_id),
        start_date: (row.start_date as string | null) ?? null,
        state__color: String(state?.color ?? ""),
        state__group: String(state?.state_group ?? "backlog"),
        state__name: String(state?.name ?? ""),
        workspace__slug: slug,
        type_id: null,
      };
    });
  }
);

// The editor's @mention suggestions (Django's entity-search with query_type=user_mention): people
// in the project when the editor names one, else everyone in the workspace.
route("GET", "/api/workspaces/:slug/entity-search", async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const types = String(request.params.query_type ?? "").split(",");
  if (!types.includes("user_mention")) return {};
  const query = String(request.params.query ?? "").toLowerCase();
  const count = Number(request.params.count) || 5;
  const itemProject = request.params.issue_id
    ? (await rows(s.copy, "SELECT project_id FROM work_items WHERE id = ?", request.params.issue_id))[0]?.project_id
    : undefined;
  const projectId = request.params.project_id ?? itemProject;
  const inProject = projectId
    ? new Set(
        (await rows(s.copy, "SELECT user_id FROM project_members WHERE project_id = ?", projectId)).map((row) =>
          String(row.user_id)
        )
      )
    : null;
  const people = (await context.api.members(slug!))
    .filter((member) => !inProject || inProject.has(member.userId))
    .filter((member) => member.displayName.toLowerCase().includes(query))
    .slice(0, count);
  return {
    user_mention: people.map((member) => ({
      member__id: member.userId,
      member__display_name: member.displayName,
      member__avatar_url: "",
    })),
  };
});
