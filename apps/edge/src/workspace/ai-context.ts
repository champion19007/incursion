// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Server-side SQLite context readers for AI features (inside WorkspaceDO). All reads check the
// actor's project membership before returning project names, labels, members, cycles or items.

import { fail, ok, type TResult } from "../sql";
import { canSeeWorkItem, ROLE, type TRole } from "./permissions";
import { projectRole, rowOf, type TSqlLike } from "./sync/model";
import type { TRow } from "./sync/types";

const one = (sql: TSqlLike, query: string, ...bindings: unknown[]): TRow | undefined =>
  sql.exec(query, ...bindings).toArray()[0] as TRow | undefined;

export type TAiNamedMember = { id: string; displayName: string; email: string };
export type TAiState = { id: string; name: string; state_group: string; is_default: number; is_triage: number };
export type TAiLabel = { id: string; name: string; color: string };
export type TAiCycle = { id: string; name: string; start_date: string | null; end_date: string | null };
export type TAiModule = { id: string; name: string; status: string };

export type TAiProjectContext = {
  project: { id: string; name: string; identifier: string };
  role: TRole;
  today: string;
  members: TAiNamedMember[];
  states: TAiState[];
  labels: TAiLabel[];
  cycles: TAiCycle[];
  modules: TAiModule[];
};

const todayUtc = () => new Date().toISOString().slice(0, 10);

export const readAiProjectContext = (sql: TSqlLike, actorId: string, projectId: string): TResult<TAiProjectContext> => {
  const project = rowOf(sql, "project", projectId);
  if (!project || project.archived_at !== null) return fail(404, "project_not_found");
  const pr = projectRole(sql, actorId, projectId);
  if (pr === null) return fail(403, "not_a_project_member");

  const members = sql
    .exec(
      `SELECT pm.user_id AS id, m.display_name AS displayName, m.email AS email
       FROM project_members pm JOIN members m ON m.user_id = pm.user_id
       WHERE pm.project_id = ? ORDER BY m.display_name`,
      projectId
    )
    .toArray() as TAiNamedMember[];
  const states = sql
    .exec(
      "SELECT id, name, state_group, is_default, is_triage FROM states WHERE project_id = ? ORDER BY sort_order",
      projectId
    )
    .toArray() as TAiState[];
  const labels = sql
    .exec("SELECT id, name, color FROM labels WHERE project_id = ? ORDER BY sort_order", projectId)
    .toArray() as TAiLabel[];
  const cycles = sql
    .exec(
      "SELECT id, name, start_date, end_date FROM cycles WHERE project_id = ? AND archived_at IS NULL ORDER BY sort_order",
      projectId
    )
    .toArray() as TAiCycle[];
  const modules = sql
    .exec(
      "SELECT id, name, status FROM modules WHERE project_id = ? AND archived_at IS NULL ORDER BY sort_order",
      projectId
    )
    .toArray() as TAiModule[];

  return ok({
    project: { id: String(project.id), name: String(project.name), identifier: String(project.identifier) },
    role: pr,
    today: todayUtc(),
    members,
    states,
    labels,
    cycles,
    modules,
  });
};

export type TAiIntakeContext = {
  project: { id: string; name: string; identifier: string };
  intakeId: string;
  intakeStatus: number;
  existingDuplicateTo: string | null;
  item: {
    id: string;
    sequence_id: number;
    name: string;
    description_html: string;
    priority: string;
    label_ids: string[];
  };
  labels: TAiLabel[];
  candidates: { id: string; sequence_id: number; name: string }[];
};

const parseIdArray = (raw: unknown): string[] => {
  try {
    const parsed: unknown = JSON.parse(String(raw ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

export const readAiIntakeContext = (
  sql: TSqlLike,
  actorId: string,
  projectId: string,
  workItemId: string
): TResult<TAiIntakeContext> => {
  const project = rowOf(sql, "project", projectId);
  if (!project || project.archived_at !== null) return fail(404, "project_not_found");
  const pr = projectRole(sql, actorId, projectId);
  if (pr === null || pr < ROLE.MEMBER) return fail(403, "member_required");

  const intake = one(
    sql,
    "SELECT * FROM intake_items WHERE project_id = ? AND work_item_id = ?",
    projectId,
    workItemId
  );
  const item = rowOf(sql, "work_item", workItemId);
  if (!intake || !item || String(item.project_id) !== projectId) return fail(404, "intake_issue_not_found");

  const labels = sql
    .exec("SELECT id, name, color FROM labels WHERE project_id = ? ORDER BY sort_order", projectId)
    .toArray() as TAiLabel[];

  const candidates = sql
    .exec(
      `SELECT id, sequence_id, name FROM work_items
       WHERE project_id = ? AND id <> ? AND archived_at IS NULL
         AND id NOT IN (SELECT work_item_id FROM intake_items WHERE status IN (-1, 2))
       ORDER BY updated_at DESC LIMIT 40`,
      projectId,
      workItemId
    )
    .toArray() as { id: string; sequence_id: number; name: string }[];

  return ok({
    project: { id: String(project.id), name: String(project.name), identifier: String(project.identifier) },
    intakeId: String(intake.id),
    intakeStatus: Number(intake.status),
    existingDuplicateTo: intake.duplicate_to ? String(intake.duplicate_to) : null,
    item: {
      id: String(item.id),
      sequence_id: Number(item.sequence_id),
      name: String(item.name),
      description_html: String(item.description_html ?? ""),
      priority: String(item.priority ?? "none"),
      label_ids: parseIdArray(item.label_ids),
    },
    labels,
    candidates,
  });
};

export type TAiSplitContext = {
  project: { id: string; name: string; identifier: string };
  item: {
    id: string;
    sequence_id: number;
    name: string;
    description_html: string;
    priority: string;
  };
  existingChildren: string[];
};

export const readAiSplitContext = (
  sql: TSqlLike,
  actorId: string,
  projectId: string,
  workItemId: string
): TResult<TAiSplitContext> => {
  const project = rowOf(sql, "project", projectId);
  if (!project || project.archived_at !== null) return fail(404, "project_not_found");
  const pr = projectRole(sql, actorId, projectId);
  if (pr === null || pr < ROLE.MEMBER) return fail(403, "member_required");

  const item = rowOf(sql, "work_item", workItemId);
  if (!item || String(item.project_id) !== projectId) return fail(404, "work_item_not_found");
  if (!canSeeWorkItem(pr, project.guest_view_all_features === 1, String(item.created_by) === actorId)) {
    return fail(404, "work_item_not_found");
  }

  const children = sql
    .exec(
      "SELECT name FROM work_items WHERE project_id = ? AND parent_id = ? ORDER BY sequence_id",
      projectId,
      workItemId
    )
    .toArray() as TRow[];

  return ok({
    project: { id: String(project.id), name: String(project.name), identifier: String(project.identifier) },
    item: {
      id: String(item.id),
      sequence_id: Number(item.sequence_id),
      name: String(item.name),
      description_html: String(item.description_html ?? ""),
      priority: String(item.priority ?? "none"),
    },
    existingChildren: children.map((c) => String(c.name)),
  });
};

export type TAiRecapContext = {
  project: { id: string; name: string; identifier: string };
  periodStart: string;
  periodEnd: string;
  stats: {
    openCount: number;
    createdThisWeek: number;
    completedThisWeek: number;
    inProgressCount: number;
    overdueCount: number;
  };
  completedItems: { key: string; name: string }[];
  inProgressItems: { key: string; name: string; priority: string }[];
  overdueItems: { key: string; name: string; target_date: string; priority: string }[];
  createdItems: { key: string; name: string }[];
};

export const readAiWeeklyRecapContext = (
  sql: TSqlLike,
  actorId: string,
  projectId: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): TResult<TAiRecapContext> => {
  const project = rowOf(sql, "project", projectId);
  if (!project || project.archived_at !== null) return fail(404, "project_not_found");
  const pr = projectRole(sql, actorId, projectId);
  if (pr === null) return fail(403, "not_a_project_member");

  const guestAll = project.guest_view_all_features === 1;
  const weekAgo = nowSeconds - 7 * 86_400;
  const today = new Date(nowSeconds * 1000).toISOString().slice(0, 10);
  const weekStartDay = new Date(weekAgo * 1000).toISOString().slice(0, 10);
  const identifier = String(project.identifier);

  const items = (
    sql
      .exec(
        `SELECT w.*, s.state_group AS state_group FROM work_items w
         LEFT JOIN states s ON s.id = w.state_id
         WHERE w.project_id = ? AND w.archived_at IS NULL
           AND w.id NOT IN (SELECT work_item_id FROM intake_items WHERE status IN (-2, -1, 0, 2))
         ORDER BY w.updated_at DESC`,
        projectId
      )
      .toArray() as TRow[]
  ).filter((row) => canSeeWorkItem(pr, guestAll, String(row.created_by) === actorId));

  const keyOf = (row: TRow) => `${identifier}-${String(row.sequence_id)}`;
  const created = items.filter((row) => Number(row.created_at) >= weekAgo);
  const completed = items.filter((row) => row.state_group === "completed" && Number(row.updated_at) >= weekAgo);
  const inProgress = items.filter((row) => row.state_group === "started");
  const open = items.filter((row) => row.state_group !== "completed" && row.state_group !== "cancelled");
  const overdue = open.filter((row) => typeof row.target_date === "string" && row.target_date.slice(0, 10) < today);

  return ok({
    project: { id: String(project.id), name: String(project.name), identifier },
    periodStart: weekStartDay,
    periodEnd: today,
    stats: {
      openCount: open.length,
      createdThisWeek: created.length,
      completedThisWeek: completed.length,
      inProgressCount: inProgress.length,
      overdueCount: overdue.length,
    },
    completedItems: completed.slice(0, 25).map((r) => ({ key: keyOf(r), name: String(r.name) })),
    inProgressItems: inProgress.slice(0, 20).map((r) => ({
      key: keyOf(r),
      name: String(r.name),
      priority: String(r.priority ?? "none"),
    })),
    overdueItems: overdue.slice(0, 20).map((r) => ({
      key: keyOf(r),
      name: String(r.name),
      target_date: String(r.target_date).slice(0, 10),
      priority: String(r.priority ?? "none"),
    })),
    createdItems: created.slice(0, 20).map((r) => ({ key: keyOf(r), name: String(r.name) })),
  });
};

export type TAiCycleWrapUpContext = {
  project: { id: string; name: string; identifier: string };
  cycle: {
    id: string;
    name: string;
    description: string;
    start_date: string | null;
    end_date: string | null;
  };
  stats: {
    totalItems: number;
    completedCount: number;
    carryOverCount: number;
    cancelledCount: number;
    completionRate: number;
  };
  completedItems: { key: string; name: string; priority: string }[];
  carryOverItems: { key: string; name: string; priority: string; stateName: string }[];
};

export const readAiCycleWrapUpContext = (
  sql: TSqlLike,
  actorId: string,
  projectId: string,
  cycleId: string
): TResult<TAiCycleWrapUpContext> => {
  const project = rowOf(sql, "project", projectId);
  if (!project || project.archived_at !== null) return fail(404, "project_not_found");
  const pr = projectRole(sql, actorId, projectId);
  if (pr === null) return fail(403, "not_a_project_member");

  const cycle = rowOf(sql, "cycle", cycleId);
  if (!cycle || String(cycle.project_id) !== projectId) return fail(404, "cycle_not_found");

  const guestAll = project.guest_view_all_features === 1;
  const identifier = String(project.identifier);
  const items = (
    sql
      .exec(
        `SELECT w.*, s.state_group AS state_group, s.name AS state_name FROM work_items w
         LEFT JOIN states s ON s.id = w.state_id
         WHERE w.project_id = ? AND w.cycle_id = ? AND w.archived_at IS NULL
           AND w.id NOT IN (SELECT work_item_id FROM intake_items WHERE status IN (-2, -1, 0, 2))
         ORDER BY w.sequence_id`,
        projectId,
        cycleId
      )
      .toArray() as TRow[]
  ).filter((row) => canSeeWorkItem(pr, guestAll, String(row.created_by) === actorId));

  const keyOf = (row: TRow) => `${identifier}-${String(row.sequence_id)}`;
  const completed = items.filter((r) => r.state_group === "completed");
  const cancelled = items.filter((r) => r.state_group === "cancelled");
  const carryOver = items.filter((r) => r.state_group !== "completed" && r.state_group !== "cancelled");
  const denom = Math.max(1, items.length - cancelled.length);
  const completionRate = Math.round((completed.length / denom) * 100);

  return ok({
    project: { id: String(project.id), name: String(project.name), identifier },
    cycle: {
      id: String(cycle.id),
      name: String(cycle.name),
      description: String(cycle.description ?? ""),
      start_date: cycle.start_date ? String(cycle.start_date).slice(0, 10) : null,
      end_date: cycle.end_date ? String(cycle.end_date).slice(0, 10) : null,
    },
    stats: {
      totalItems: items.length,
      completedCount: completed.length,
      carryOverCount: carryOver.length,
      cancelledCount: cancelled.length,
      completionRate,
    },
    completedItems: completed.slice(0, 30).map((r) => ({
      key: keyOf(r),
      name: String(r.name),
      priority: String(r.priority ?? "none"),
    })),
    carryOverItems: carryOver.slice(0, 30).map((r) => ({
      key: keyOf(r),
      name: String(r.name),
      priority: String(r.priority ?? "none"),
      stateName: String(r.state_name ?? "Open"),
    })),
  });
};

export type TAiWorkspaceAgentContext = {
  today: string;
  actorId: string;
  workspaceRole: TRole;
  projects: { id: string; name: string; identifier: string; role: TRole | null }[];
  existingIdentifiers: string[];
  targetProject: {
    id: string;
    name: string;
    identifier: string;
    labels: TAiLabel[];
    items: { id: string; key: string; name: string }[];
  } | null;
};

export const readAiWorkspaceAgentContext = (
  sql: TSqlLike,
  actorId: string,
  projectId?: string
): TResult<TAiWorkspaceAgentContext> => {
  const wsMember = one(sql, "SELECT role FROM members WHERE user_id = ?", actorId);
  if (!wsMember) return fail(403, "not_a_workspace_member");
  const workspaceRole = Number(wsMember.role) as TRole;

  const allProjects = sql
    .exec("SELECT id, name, identifier, network FROM projects WHERE archived_at IS NULL ORDER BY updated_at DESC")
    .toArray() as TRow[];

  const visibleProjects: { id: string; name: string; identifier: string; role: TRole | null }[] = [];
  const existingIdentifiers: string[] = [];
  for (const proj of allProjects) {
    existingIdentifiers.push(String(proj.identifier).toUpperCase());
    const pr = projectRole(sql, actorId, String(proj.id));
    if (pr !== null || Number(proj.network) === 2) {
      visibleProjects.push({
        id: String(proj.id),
        name: String(proj.name),
        identifier: String(proj.identifier),
        role: pr,
      });
    }
  }

  let targetProject: TAiWorkspaceAgentContext["targetProject"] = null;
  if (projectId) {
    const project = rowOf(sql, "project", projectId);
    if (!project || project.archived_at !== null) return fail(404, "project_not_found");
    const pr = projectRole(sql, actorId, projectId);
    if (pr === null || pr < ROLE.MEMBER) return fail(403, "member_required");
    const identifier = String(project.identifier);
    const labels = sql
      .exec("SELECT id, name, color FROM labels WHERE project_id = ? ORDER BY sort_order", projectId)
      .toArray() as TAiLabel[];
    const guestAll = project.guest_view_all_features === 1;
    const rawItems = (
      sql
        .exec(
          `SELECT id, sequence_id, name, created_by FROM work_items
           WHERE project_id = ? AND archived_at IS NULL
             AND id NOT IN (SELECT work_item_id FROM intake_items WHERE status IN (-2, -1, 0, 2))
           ORDER BY updated_at DESC LIMIT 40`,
          projectId
        )
        .toArray() as TRow[]
    ).filter((row) => canSeeWorkItem(pr, guestAll, String(row.created_by) === actorId));

    targetProject = {
      id: projectId,
      name: String(project.name),
      identifier,
      labels,
      items: rawItems.map((r) => ({
        id: String(r.id),
        key: `${identifier}-${String(r.sequence_id)}`,
        name: String(r.name),
      })),
    };
  }

  return ok({
    today: todayUtc(),
    actorId,
    workspaceRole,
    projects: visibleProjects.slice(0, 40),
    existingIdentifiers,
    targetProject,
  });
};
