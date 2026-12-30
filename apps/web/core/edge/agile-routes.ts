/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The agile module on the edge backend (phase 4), answering the fork's endpoints (Django:
// app/views/agile*.py) from the synced copy. So far: the configuration, with its custom project
// roles. The server checks every change, and checks each role holder's changes everywhere in
// the project (apps/edge/src/workspace/sync/agile.ts).

import type { TRow } from "@plane/edge-sync";
import { MEMBER_REQUIRED, planningRole } from "./planning-tools";
import { one, route, rows, write, writeExplained } from "./router";
import { bodyOf, scope, type TScope } from "./scope";
import { EdgeHttpError } from "./session";

const A = "/api/workspaces/:slug/projects/:projectId/agile";
const ADMIN = 20;
const MEMBER = 15;

const MESSAGES = {
  codes: {
    member_required: MEMBER_REQUIRED,
    not_a_project_member: MEMBER_REQUIRED,
    project_admin_required: "Only project administrators can configure agile planning.",
    configuration_changed: "Configuration changed. Reload it before saving.",
  },
  fields: {
    version: "Reload the configuration before saving.",
    lanes: "Swimlanes need different identifiers like ops and names; keep existing identifiers.",
    estimation_roles: "Estimation roles need different identifiers and names; keep existing identifiers.",
    custom_fields: "Keep existing identifiers, types and options to preserve data.",
    wip_limits: "Choose configured swimlanes and states in this project, with limits of 1 to 10000.",
    severities: "Severities need different identifiers; keep existing identifiers.",
    priorities: "Priorities need different identifiers and a native level; keep existing identifiers.",
    issue_types: "Types need different identifiers; keep existing identifiers.",
    workflows: "Choose project states for each classification.",
    roles:
      "Each role needs viewing access and supported permissions. Assign each active project member to at most one role; administrators keep full access.",
  },
};

const save = (...args: Parameters<typeof write>) => writeExplained(MESSAGES, ...args);

const LISTS = [
  "lanes",
  "estimation_roles",
  "custom_fields",
  "severities",
  "priorities",
  "issue_types",
  "roles",
] as const;
const MAPS = ["wip_limits", "workflows"] as const;

const parsed = <T>(value: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
};

const configOf = (s: TScope, projectId: string) =>
  one(s.copy, "SELECT * FROM agile_configs WHERE project_id = ?", projectId);

export type TAgileOption = { id: string; name: string; level?: string; type?: string; options?: string[] };

/** Limits and allowed states without the ones for states that were deleted since. */
const forStates = (config: TRow, stateIds: Set<string>) => {
  const limits = Object.entries(parsed<Record<string, number>>(config.wip_limits ?? "{}", {}));
  const allowed = Object.entries(parsed<Record<string, string[]>>(config.workflows ?? "{}", {}));
  return {
    wip_limits: Object.fromEntries(limits.filter(([key]) => stateIds.has(key.split(":").at(-1)!))),
    workflows: Object.fromEntries(
      allowed
        .map(([kind, ids]): [string, string[]] => [kind, ids.filter((id) => stateIds.has(id))])
        .filter(([, ids]) => ids.length > 0)
    ),
  };
};

/** The project's agile configuration, parsed; empty lists when it has none yet. */
export const agileConfig = async (s: TScope, projectId: string) => {
  const row: TRow = (await configOf(s, projectId)) ?? {};
  const states = await rows(s.copy, "SELECT id FROM states WHERE project_id = ?", projectId);
  const list = (key: string) => parsed<TAgileOption[]>(row[key] ?? "[]", []);
  return {
    lanes: list("lanes"),
    roles: list("estimation_roles"),
    fields: list("custom_fields"),
    severities: list("severities"),
    priorities: list("priorities"),
    types: list("issue_types"),
    workflows: forStates(row, new Set(states.map((state) => String(state.id)))).workflows,
  };
};

/** The configuration screen's data (agile.py AgileConfigurationEndpoint.get). */
const configuration = async (context: Parameters<typeof scope>[0], s: TScope, projectId: string, role: number) => {
  const config: TRow = (await configOf(s, projectId)) ?? { version: 0 };
  const names = new Map((await context.api.members(s.workspace.slug).catch(() => [])).map((m) => [m.userId, m]));
  const members = (
    await rows(
      s.copy,
      "SELECT user_id, role FROM project_members WHERE project_id = ? AND role >= ?",
      projectId,
      MEMBER
    )
  ).map((row) => ({
    id: String(row.user_id),
    name: names.get(String(row.user_id))?.displayName ?? "",
    role: Number(row.role),
  }));
  // Work items in each state, in all and per swimlane ("" is no swimlane), for the WIP limits.
  const counts = new Map<string, number>();
  const laneCounts: Record<string, Record<string, number>> = {};
  for (const row of await rows(
    s.copy,
    `SELECT w.state_id, coalesce(a.lane, '') AS lane, count(*) AS n FROM work_items w LEFT JOIN agile_items a ON a.id = w.id
     WHERE w.project_id = ? AND w.archived_at IS NULL GROUP BY w.state_id, 2`,
    projectId
  )) {
    const state = String(row.state_id);
    counts.set(state, (counts.get(state) ?? 0) + Number(row.n));
    (laneCounts[String(row.lane)] ??= {})[state] = Number(row.n);
  }
  const states = await rows(
    s.copy,
    "SELECT * FROM states WHERE project_id = ? AND is_triage = 0 ORDER BY sort_order, id",
    projectId
  );
  return {
    version: Number(config.version ?? 0),
    ...Object.fromEntries(LISTS.map((key) => [key, parsed(config[key] ?? "[]", [])])),
    ...forStates(config, new Set(states.map((state) => String(state.id)))),
    members,
    lane_counts: laneCounts,
    can_configure: role >= ADMIN,
    states: states.map((state) => ({
      id: String(state.id),
      name: String(state.name),
      group: String(state.state_group),
      color: String(state.color),
      count: counts.get(String(state.id)) ?? 0,
    })),
  };
};

route("GET", `${A}/configuration`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  return configuration(context, s, projectId!, role);
});

route("PATCH", `${A}/configuration`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const role = await planningRole(s, projectId!);
  if (role < ADMIN) throw new EdgeHttpError(403, { detail: MESSAGES.codes.project_admin_required });
  const input = bodyOf(request.body);
  const fields: Record<string, unknown> = { version: input.version };
  for (const key of [...LISTS, ...MAPS]) if (key in input) fields[key] = input[key];
  const existing = await configOf(s, projectId!);
  if (existing) await save(context, s.copy, "agile_config", "update", String(existing.id), fields);
  else await save(context, s.copy, "agile_config", "create", context.newId(), { ...fields, project_id: projectId });
  return configuration(context, s, projectId!, role);
});
