/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Time tracking on the edge backend (phase 4), answering the fork's timesheet endpoints
// (Django: app/views/time_entry.py) from the synced copy. The copy holds only the entries this
// person may see: their own, and everyone's for project admins. The server checks every write.

import type { TRow } from "@plane/edge-sync";
import { one, route, rows, write, type TEdgeContext } from "./router";
import { bodyOf, scope, type TScope } from "./routes";
import { EdgeHttpError } from "./session";

const T = "/api/workspaces/:slug/projects/:projectId/time-entries";
const ADMIN = 20;
const MEMBER = 15;

/** The date today in the person's time zone (Django: time_entry_today). */
export const localToday = (timeZone: string | undefined, now = new Date()) => {
  try {
    // en-CA formats dates as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", timeZone ? { timeZone } : {}).format(now);
  } catch {
    throw new EdgeHttpError(400, { time_zone: ["Choose a valid IANA timezone."] });
  }
};

const addDays = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** The Monday of the week a date falls in. */
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** Time tracking is for project admins and members (time_entry.py get_project). */
const roleFor = async (s: TScope, projectId: string) => {
  const membership = await one(
    s.copy,
    "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    s.me.id
  );
  const role = Number(membership?.role ?? 0);
  if (role < MEMBER) {
    throw new EdgeHttpError(403, { detail: "You must be an active project member to use time tracking." });
  }
  return role;
};

const ENTRY_SELECT = `
  SELECT t.*, w.name AS item_name, w.sequence_id AS item_sequence, p.identifier AS project_identifier
  FROM time_entries t
  JOIN work_items w ON w.id = t.work_item_id
  JOIN projects p ON p.id = t.project_id`;

const toEntry = (row: TRow, names: Map<string, string>) => ({
  id: String(row.id),
  project_id: String(row.project_id),
  issue_id: String(row.work_item_id),
  issue_name: String(row.item_name ?? ""),
  sequence_id: Number(row.item_sequence),
  project_identifier: String(row.project_identifier ?? ""),
  user_id: String(row.user_id),
  user_name: names.get(String(row.user_id)) ?? "",
  spent_on: String(row.spent_on),
  duration_minutes: Number(row.duration_minutes),
  note: String(row.note ?? ""),
  created_at: new Date(Number(row.created_at) * 1000).toISOString(),
  updated_at: new Date(Number(row.updated_at) * 1000).toISOString(),
});

const namesOf = async (context: TEdgeContext, slug: string) =>
  new Map((await context.api.members(slug).catch(() => [])).map((m) => [m.userId, m.displayName]));

/** The serializer's checks, so the form shows Django's messages before anything is sent. */
const inputOf = (body: unknown, timeZone: string | undefined, creating: boolean) => {
  const input = bodyOf(body);
  const fields: Record<string, unknown> = {};
  const errors: Record<string, string[]> = {};
  if ("spent_on" in input || creating) {
    if (!isDay(input.spent_on)) errors.spent_on = ["Enter a valid date."];
    else if (input.spent_on > localToday(timeZone)) errors.spent_on = ["Time cannot be logged for a future date."];
    else fields.spent_on = input.spent_on;
  }
  if ("duration_minutes" in input || creating) {
    const minutes = Number(input.duration_minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      errors.duration_minutes = ["Enter whole minutes from 1 to 1440."];
    } else fields.duration_minutes = minutes;
  }
  if ("note" in input) {
    const note = String(input.note ?? "");
    if (note.length > 2000) errors.note = ["Ensure this field has no more than 2000 characters."];
    else fields.note = note;
  }
  if (Object.keys(errors).length > 0) throw new EdgeHttpError(400, errors);
  return fields;
};

/** The server's refusal codes, in Django's words. */
const MESSAGES: Record<string, string> = {
  own_entries_only: "You can only change your own time entries.",
  member_required: "You must be an active project member to use time tracking.",
  not_a_project_member: "You must be an active project member to use time tracking.",
  time_entry_not_found: "Not found.",
};

const writeEntry = async (...args: Parameters<typeof write>) => {
  try {
    await write(...args);
  } catch (error) {
    if (error instanceof EdgeHttpError && typeof error.data.error === "string" && MESSAGES[error.data.error]) {
      throw new EdgeHttpError(error.status, { detail: MESSAGES[error.data.error] });
    }
    throw error;
  }
};

const entryById = async (s: TScope, projectId: string, entryId: string) => {
  const row = await one(s.copy, `${ENTRY_SELECT} WHERE t.id = ? AND t.project_id = ?`, entryId, projectId);
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  return row;
};

route("GET", T, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const role = await roleFor(s, projectId!);
  const p = request.params;
  const scopeName = p.scope ?? "mine";
  if (scopeName !== "mine" && scopeName !== "project") {
    throw new EdgeHttpError(400, { scope: [`"${scopeName}" is not a valid choice.`] });
  }
  if (scopeName === "project" && role < ADMIN) {
    throw new EdgeHttpError(403, { detail: "Only project administrators can view the project timesheet." });
  }
  if (p.week_start !== undefined && !isDay(p.week_start)) {
    throw new EdgeHttpError(400, { week_start: ["Enter a valid date."] });
  }
  const start = mondayOf(p.week_start ?? localToday(p.time_zone));
  const end = addDays(start, 7);
  const conditions = ["t.project_id = ?", "t.spent_on >= ?", "t.spent_on < ?"];
  const bindings: unknown[] = [projectId, start, end];
  if (scopeName === "mine") {
    conditions.push("t.user_id = ?");
    bindings.push(s.me.id);
  }
  if (p.issue_id) {
    conditions.push("t.work_item_id = ?");
    bindings.push(p.issue_id);
  }
  const found = await rows(
    s.copy,
    `${ENTRY_SELECT} WHERE ${conditions.join(" AND ")} ORDER BY t.spent_on DESC, t.created_at DESC, t.id`,
    ...bindings
  );
  const names = await namesOf(context, slug!);
  const daily: Record<string, number> = {};
  for (const row of found)
    daily[String(row.spent_on)] = (daily[String(row.spent_on)] ?? 0) + Number(row.duration_minutes);
  return {
    results: found.map((row) => toEntry(row, names)),
    total_minutes: found.reduce((sum, row) => sum + Number(row.duration_minutes), 0),
    daily_totals: daily,
    week_start: start,
    week_end: addDays(start, 6),
    scope: scopeName,
    can_view_project: role >= ADMIN,
  };
});

route("POST", T, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await roleFor(s, projectId!);
  const input = bodyOf(request.body);
  const item = await one(
    s.copy,
    "SELECT id FROM work_items WHERE id = ? AND project_id = ?",
    String(input.issue_id ?? ""),
    projectId
  );
  if (!item) throw new EdgeHttpError(400, { issue_id: ["Choose a work item in this project."] });
  const fields = inputOf(request.body, request.params.time_zone, true);
  const entryId = context.newId();
  await writeEntry(context, s.copy, "time_entry", "create", entryId, { work_item_id: item.id, ...fields });
  return toEntry(await entryById(s, projectId!, entryId), await namesOf(context, slug!));
});

route("PATCH", `${T}/:entryId`, async (request, context, { slug, projectId, entryId }) => {
  const s = await scope(context, slug!);
  await roleFor(s, projectId!);
  const existing = await entryById(s, projectId!, entryId!);
  if (existing.user_id !== s.me.id) throw new EdgeHttpError(403, { detail: MESSAGES.own_entries_only });
  const issueId = bodyOf(request.body).issue_id;
  if (issueId !== undefined && issueId !== existing.work_item_id) {
    throw new EdgeHttpError(400, {
      issue_id: ["Time cannot move to another work item. Delete it and log it on the other item."],
    });
  }
  const fields = inputOf(request.body, request.params.time_zone, false);
  if (Object.keys(fields).length > 0) {
    await writeEntry(context, s.copy, "time_entry", "update", entryId!, fields);
  }
  return toEntry(await entryById(s, projectId!, entryId!), await namesOf(context, slug!));
});

route("DELETE", `${T}/:entryId`, async (_r, context, { slug, projectId, entryId }) => {
  const s = await scope(context, slug!);
  await roleFor(s, projectId!);
  const existing = await entryById(s, projectId!, entryId!);
  if (existing.user_id !== s.me.id) throw new EdgeHttpError(403, { detail: MESSAGES.own_entries_only });
  await writeEntry(context, s.copy, "time_entry", "delete", entryId!);
  return null;
});
