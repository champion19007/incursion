/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Agile reports on the edge backend (phase 4h), answering the fork's endpoints (Django:
// agile_operations.py AgileReportsEndpoint and AgileTimelineEndpoint) from the synced copy:
// - current totals and sprint velocity, worked out here with the server's own totals code;
// - the burndown, from the daily snapshots only the server writes;
// - the timeline, from the agile history (Plane's own activity log is not on edge yet).

import { agileSnapshotId, agileTotals, TOTALS_SELECT, type TRow } from "@plane/edge-sync";
import { agileConfig } from "./agile-routes";
import { iso, MEMBER_REQUIRED, planningRole } from "./planning-tools";
import { one, route, rows, writeExplained, type TEdgeContext } from "./router";
import { scope, type TScope } from "./routes";
import { EdgeHttpError } from "./session";

const A = "/api/workspaces/:slug/projects/:projectId/agile";

const MESSAGES = {
  codes: {
    member_required: MEMBER_REQUIRED,
    not_a_project_member: MEMBER_REQUIRED,
    snapshot_day: "The day changed while recording. Try again.",
  },
};

/** Python's Decimal quantize to one place: halves go to the even digit. */
export const toTenths = (value: number) => {
  const scaled = value * 10;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  const rounded = Math.abs(diff - 0.5) < 1e-9 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(scaled);
  return (rounded / 10).toFixed(1);
};

const report = async (s: TScope, projectId: string, cycleParam: string) => {
  const config = await agileConfig(s, projectId);
  const roleIds = config.roles.map((role) => role.id);
  const items = await rows(s.copy, `${TOTALS_SELECT} WHERE w.project_id = ? AND w.archived_at IS NULL`, projectId);
  let inScope = items;
  if (cycleParam !== "project") {
    const cycle = await one(s.copy, "SELECT id FROM cycles WHERE id = ? AND project_id = ?", cycleParam, projectId);
    if (!cycle) throw new EdgeHttpError(404, { detail: "Not found." });
    inScope = items.filter((item) => item.cycle_id === cycleParam);
  }
  const snapshots = (
    await rows(
      s.copy,
      "SELECT day, totals FROM agile_snapshots WHERE project_id = ? AND scope = ? ORDER BY day",
      projectId,
      cycleParam
    )
  ).map((row) => ({ day: String(row.day), totals: JSON.parse(String(row.totals)) as unknown }));

  // The last 24 cycles, newest first (cycles without a start date first, as in Postgres).
  const cycles = await rows(s.copy, "SELECT * FROM cycles WHERE project_id = ? AND archived_at IS NULL", projectId);
  cycles.sort(
    (a, b) =>
      String(b.start_date ?? "￿").localeCompare(String(a.start_date ?? "￿")) || String(a.id).localeCompare(String(b.id))
  );
  const velocity = cycles.slice(0, 24).map((cycle: TRow) =>
    Object.assign(
      {
        id: String(cycle.id),
        name: String(cycle.name),
        start_date: (cycle.start_date as string | null) ?? null,
        end_date: (cycle.end_date as string | null) ?? null,
      },
      agileTotals(
        items.filter((item) => item.cycle_id === cycle.id),
        roleIds
      )
    )
  );
  const todayDate = new Date().toISOString().slice(0, 10);
  const ended = velocity
    .filter((row) => row.end_date && row.end_date < todayDate)
    .map((row) => Number(row.completed_points));
  const average = ended.length > 0 ? ended.reduce((sum, value) => sum + value, 0) / ended.length : null;
  const current = agileTotals(inScope, roleIds);
  const remaining = Number(current.points) - Number(current.completed_points);
  return {
    current,
    snapshots,
    velocity,
    average_velocity: average === null ? null : String(average),
    forecast_sprints: average && average > 0 ? toTenths(remaining / average) : null,
    recorded_from: snapshots[0]?.day ?? null,
  };
};

const assigneesOf = (item: TRow) => {
  try {
    return JSON.parse(String(item.assignee_ids ?? "[]")) as string[];
  } catch {
    return [];
  }
};
const isClosed = (item: TRow) => item.state_group === "completed" || item.state_group === "cancelled";

route("GET", `${A}/reports`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  return report(s, projectId!, String(request.params.cycle ?? "project"));
});

/** Asks the server to record today's snapshot for the project and its cycles. */
export const recordSnapshot = async (context: TEdgeContext, s: TScope, projectId: string) => {
  const id = agileSnapshotId(projectId, new Date().toISOString().slice(0, 10));
  const exists = await one(s.copy, "SELECT 1 FROM agile_snapshots WHERE id = ?", id);
  await writeExplained(
    MESSAGES,
    context,
    s.copy,
    "agile_snapshot",
    exists ? "update" : "create",
    id,
    exists ? { captured_at: 1 } : { project_id: projectId, captured_at: 1 }
  );
};

/** "Record today's progress". */
route("POST", `${A}/reports`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  await recordSnapshot(context, s, projectId!);
  return report(s, projectId!, "project");
});

const asText = (value: unknown) =>
  value === null || value === undefined ? null : typeof value === "string" ? value : JSON.stringify(value);

/** The project's agile history, newest first, one entry per changed field. */
route("GET", `${A}/timeline`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const number = Number(request.params.page ?? 1);
  if (!Number.isInteger(number) || number < 1) throw new EdgeHttpError(400, { page: ["Enter a valid page."] });
  const names = new Map((await context.api.members(slug!).catch(() => [])).map((m) => [m.userId, m.displayName]));
  const changes = await rows(
    s.copy,
    `SELECT c.*, w.name AS item_name, w.sequence_id, p.identifier FROM agile_changes c
     JOIN work_items w ON w.id = c.work_item_id JOIN projects p ON p.id = c.project_id
     WHERE c.project_id = ? ORDER BY c.created_at DESC, c.version DESC, c.id`,
    projectId
  );
  const entries = changes.flatMap((change) =>
    Object.entries(JSON.parse(String(change.changes)) as Record<string, { before: unknown; after: unknown }>).map(
      ([field, { before, after }]) => ({
        id: `${String(change.id)}-${field}`,
        created_at: iso(change.created_at),
        actor: names.get(String(change.created_by)) || "Former member",
        verb: "updated",
        field,
        old_value: asText(before),
        new_value: asText(after),
        issue_id: String(change.work_item_id),
        name: String(change.item_name),
        identifier: `${String(change.identifier)}-${String(change.sequence_id)}`,
      })
    )
  );
  const offset = (number - 1) * 50;
  return {
    count: entries.length,
    next_page: offset + 50 < entries.length ? number + 1 : null,
    results: entries.slice(offset, offset + 50),
  };
});

// ---------------------------------------------------------------- team

/**
 * The team page (Taiga's project team): each project member with their work here, counted from
 * the synced copy: open and closed work assigned to them, items they created, "iocaine" items
 * (hard work they took on) and comments they wrote.
 */
route("GET", `${A}/team`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await planningRole(s, projectId!);
  const members = await rows(s.copy, "SELECT user_id, role FROM project_members WHERE project_id = ?", projectId);
  const names = new Map(
    (await context.api.members(slug!).catch(() => [])).map((member) => [member.userId, member.displayName])
  );
  const items = await rows(
    s.copy,
    `SELECT w.created_by, w.assignee_ids, st.state_group, a.is_iocaine
     FROM work_items w LEFT JOIN states st ON st.id = w.state_id LEFT JOIN agile_items a ON a.id = w.id
     WHERE w.project_id = ? AND w.archived_at IS NULL`,
    projectId
  );
  const comments = await rows(
    s.copy,
    "SELECT created_by, count(*) AS n FROM comments WHERE project_id = ? GROUP BY created_by",
    projectId
  );
  const commentCount = new Map(comments.map((row) => [String(row.created_by), Number(row.n)]));
  return (
    members
      .map((member) => {
        const userId = String(member.user_id);
        const mine = items.filter((item) => assigneesOf(item).includes(userId));
        return {
          user_id: userId,
          display_name: names.get(userId) ?? "",
          role: Number(member.role),
          open: mine.filter((item) => !isClosed(item)).length,
          closed: mine.filter((item) => item.state_group === "completed").length,
          created: items.filter((item) => item.created_by === userId).length,
          iocaine: mine.filter((item) => item.is_iocaine === 1).length,
          comments: commentCount.get(userId) ?? 0,
        };
      })
      // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
      .sort((a, b) => b.closed - a.closed || a.display_name.localeCompare(b.display_name))
  );
});
