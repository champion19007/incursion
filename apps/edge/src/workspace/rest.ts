// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// REST API helpers: queries and field normalization for public /api/v1/ endpoints.

import type { TRow, TSqlLike } from "@plane/edge-sync";
import { fail, ok, type TResult } from "../sql";
import { canSeeProject, canSeeProjectContent, canSeeWorkItem, type TRole } from "./permissions";
import { projectRole } from "./sync/rows";

/** Format a database row for REST output: parses JSON array strings and converts seconds to ISO string. */
export const formatRestRow = (row: TRow): TRow => {
  const formatted: Record<string, unknown> = { ...row };
  for (const key of ["assignee_ids", "label_ids", "module_ids", "member_ids"]) {
    if (key in formatted && typeof formatted[key] === "string") {
      try {
        formatted[key] = JSON.parse(formatted[key] as string);
      } catch {
        formatted[key] = [];
      }
    }
  }
  if (typeof formatted.created_at === "number") {
    formatted.created_at = new Date((formatted.created_at as number) * 1000).toISOString();
  }
  if (typeof formatted.updated_at === "number") {
    formatted.updated_at = new Date((formatted.updated_at as number) * 1000).toISOString();
  }
  return formatted;
};

/** Resolve a project row by its UUID or identifier (e.g. "PROJ"). */
export const resolveProjectRow = (sql: TSqlLike, projectIdOrIdentifier: string): TRow | null => {
  const row = (sql
    .exec("SELECT * FROM projects WHERE id = ? OR identifier = ? LIMIT 1", projectIdOrIdentifier, projectIdOrIdentifier)
    .toArray()[0] ?? null) as TRow | null;
  return row;
};

/** Resolve a work item row by its UUID or sequence number. */
export const resolveWorkItemRow = (sql: TSqlLike, projectId: string, itemIdOrSequence: string): TRow | null => {
  if (/^\d+$/.test(itemIdOrSequence)) {
    const bySeq = (sql
      .exec(
        "SELECT * FROM work_items WHERE project_id = ? AND sequence_id = ? LIMIT 1",
        projectId,
        Number(itemIdOrSequence)
      )
      .toArray()[0] ?? null) as TRow | null;
    if (bySeq) return bySeq;
  }
  const byId = (sql
    .exec("SELECT * FROM work_items WHERE project_id = ? AND id = ? LIMIT 1", projectId, itemIdOrSequence)
    .toArray()[0] ?? null) as TRow | null;
  return byId;
};

/** Normalize client input fields for work item creation / updates. */
export const normalizeWorkItemFields = (body: Record<string, unknown>, projectId: string): Record<string, unknown> => {
  const fields: Record<string, unknown> = { project_id: projectId };
  if (body.name !== undefined) fields.name = body.name;
  if (body.description_html !== undefined) {
    fields.description_html = body.description_html;
  } else if (body.description !== undefined) {
    const desc = String(body.description);
    fields.description_html = desc.startsWith("<") ? desc : `<p>${desc}</p>`;
  }
  if (body.state_id !== undefined) fields.state_id = body.state_id;
  else if (body.state !== undefined) fields.state_id = body.state;

  if (body.priority !== undefined) fields.priority = body.priority;

  if (body.assignee_ids !== undefined) fields.assignee_ids = body.assignee_ids;
  else if (body.assignees !== undefined) fields.assignee_ids = body.assignees;

  if (body.label_ids !== undefined) fields.label_ids = body.label_ids;
  else if (body.labels !== undefined) fields.label_ids = body.labels;

  if (body.module_ids !== undefined) fields.module_ids = body.module_ids;
  else if (body.modules !== undefined) fields.module_ids = body.modules;

  if (body.cycle_id !== undefined) fields.cycle_id = body.cycle_id;
  else if (body.cycle !== undefined) fields.cycle_id = body.cycle;

  if (body.parent_id !== undefined) fields.parent_id = body.parent_id;
  else if (body.parent !== undefined) fields.parent_id = body.parent;

  if (body.start_date !== undefined) fields.start_date = body.start_date;
  if (body.target_date !== undefined) fields.target_date = body.target_date;
  if (body.sort_order !== undefined) fields.sort_order = body.sort_order;
  if (body.estimate_point !== undefined) fields.estimate_point = body.estimate_point;

  return fields;
};

/** Normalize client input fields for comment creation / updates. */
export const normalizeCommentFields = (body: Record<string, unknown>, workItemId: string): Record<string, unknown> => {
  const fields: Record<string, unknown> = { work_item_id: workItemId };
  const raw = body.body_html ?? body.comment_html ?? body.comment;
  if (raw !== undefined) {
    const s = String(raw);
    fields.body_html = s.startsWith("<") ? s : `<p>${s}</p>`;
  }
  return fields;
};

export const restListProjects = (sql: TSqlLike, actorId: string, wsRole: TRole | null): TResult<TRow[]> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const projects = sql.exec("SELECT * FROM projects ORDER BY created_at").toArray() as TRow[];
  const visible = projects.filter((p) => {
    const pr = projectRole(sql, actorId, String(p.id));
    return canSeeProject(wsRole, pr, Number(p.network));
  });
  return ok(visible.map(formatRestRow));
};

export const restGetProject = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string
): TResult<TRow> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const pr = projectRole(sql, actorId, String(project.id));
  if (!canSeeProject(wsRole, pr, Number(project.network))) return fail(403, "project_access_denied");
  return ok(formatRestRow(project));
};

export const restListWorkItems = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string,
  filters: Record<string, string>
): TResult<TRow[]> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const projectId = String(project.id);
  const pr = projectRole(sql, actorId, projectId);
  if (!canSeeProject(wsRole, pr, Number(project.network)) || !canSeeProjectContent(pr)) {
    return fail(403, "project_access_denied");
  }

  let query = "SELECT * FROM work_items WHERE project_id = ?";
  const bindings: unknown[] = [projectId];
  if (filters.state_id) {
    query += " AND state_id = ?";
    bindings.push(filters.state_id);
  }
  if (filters.priority) {
    query += " AND priority = ?";
    bindings.push(filters.priority);
  }
  if (filters.cycle_id) {
    query += " AND cycle_id = ?";
    bindings.push(filters.cycle_id);
  }
  if (filters.parent_id) {
    query += " AND parent_id = ?";
    bindings.push(filters.parent_id);
  }
  query += " ORDER BY sort_order, created_at";
  const rows = sql.exec(query, ...bindings).toArray() as TRow[];
  const visible = rows.filter((row) =>
    canSeeWorkItem(pr, project.guest_view_all_features === 1, row.created_by === actorId)
  );

  let result = visible;
  if (filters.search) {
    const s = filters.search.toLowerCase();
    result = result.filter((row) =>
      String(row.name ?? "")
        .toLowerCase()
        .includes(s)
    );
  }
  if (filters.assignee_id) {
    result = result.filter((row) => {
      try {
        const arr = JSON.parse(String(row.assignee_ids ?? "[]"));
        return Array.isArray(arr) && arr.includes(filters.assignee_id);
      } catch {
        return false;
      }
    });
  }
  return ok(result.map(formatRestRow));
};

export const restGetWorkItem = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string,
  itemIdOrSequence: string
): TResult<TRow> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const projectId = String(project.id);
  const pr = projectRole(sql, actorId, projectId);
  if (!canSeeProject(wsRole, pr, Number(project.network))) return fail(403, "project_access_denied");

  const item = resolveWorkItemRow(sql, projectId, itemIdOrSequence);
  if (!item) return fail(404, "work_item_not_found");
  if (!canSeeWorkItem(pr, project.guest_view_all_features === 1, item.created_by === actorId)) {
    return fail(404, "work_item_not_found");
  }
  return ok(formatRestRow(item));
};

export const restListStates = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string
): TResult<TRow[]> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const projectId = String(project.id);
  const pr = projectRole(sql, actorId, projectId);
  if (!canSeeProject(wsRole, pr, Number(project.network)) || !canSeeProjectContent(pr)) {
    return fail(403, "project_access_denied");
  }
  const states = sql
    .exec("SELECT * FROM states WHERE project_id = ? ORDER BY sort_order", projectId)
    .toArray() as TRow[];
  return ok(states.map(formatRestRow));
};

export const restListLabels = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string
): TResult<TRow[]> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const projectId = String(project.id);
  const pr = projectRole(sql, actorId, projectId);
  if (!canSeeProject(wsRole, pr, Number(project.network)) || !canSeeProjectContent(pr)) {
    return fail(403, "project_access_denied");
  }
  const labels = sql
    .exec("SELECT * FROM labels WHERE project_id = ? ORDER BY sort_order", projectId)
    .toArray() as TRow[];
  return ok(labels.map(formatRestRow));
};

export const restListCycles = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string
): TResult<TRow[]> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const projectId = String(project.id);
  const pr = projectRole(sql, actorId, projectId);
  if (!canSeeProject(wsRole, pr, Number(project.network)) || !canSeeProjectContent(pr)) {
    return fail(403, "project_access_denied");
  }
  const cycles = sql
    .exec("SELECT * FROM cycles WHERE project_id = ? ORDER BY sort_order, created_at", projectId)
    .toArray() as TRow[];
  return ok(cycles.map(formatRestRow));
};

export const restListModules = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string
): TResult<TRow[]> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const projectId = String(project.id);
  const pr = projectRole(sql, actorId, projectId);
  if (!canSeeProject(wsRole, pr, Number(project.network)) || !canSeeProjectContent(pr)) {
    return fail(403, "project_access_denied");
  }
  const modules = sql
    .exec("SELECT * FROM modules WHERE project_id = ? ORDER BY sort_order, created_at", projectId)
    .toArray() as TRow[];
  return ok(modules.map(formatRestRow));
};

export const restListComments = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string,
  itemIdOrSequence: string
): TResult<TRow[]> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const projectId = String(project.id);
  const pr = projectRole(sql, actorId, projectId);
  if (!canSeeProject(wsRole, pr, Number(project.network))) return fail(403, "project_access_denied");

  const item = resolveWorkItemRow(sql, projectId, itemIdOrSequence);
  if (!item) return fail(404, "work_item_not_found");
  if (!canSeeWorkItem(pr, project.guest_view_all_features === 1, item.created_by === actorId)) {
    return fail(404, "work_item_not_found");
  }
  const comments = sql
    .exec("SELECT * FROM comments WHERE work_item_id = ? ORDER BY created_at ASC", String(item.id))
    .toArray() as TRow[];
  return ok(comments.map(formatRestRow));
};

export const restListProjectMembers = (
  sql: TSqlLike,
  actorId: string,
  wsRole: TRole | null,
  projectIdOrIdentifier: string
): TResult<TRow[]> => {
  if (wsRole === null) return fail(403, "not_a_member");
  const project = resolveProjectRow(sql, projectIdOrIdentifier);
  if (!project) return fail(404, "project_not_found");
  const projectId = String(project.id);
  const pr = projectRole(sql, actorId, projectId);
  // A public project is listed to every workspace member, but who is in it is project content.
  if (!canSeeProject(wsRole, pr, Number(project.network)) || !canSeeProjectContent(pr)) {
    return fail(403, "project_access_denied");
  }

  const members = sql.exec("SELECT * FROM project_members WHERE project_id = ?", projectId).toArray() as TRow[];
  return ok(members.map(formatRestRow));
};
