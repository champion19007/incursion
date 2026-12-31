/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Recurring work items on the edge backend ("every Monday: standup notes"). Stored and synced
// like automation rules; WorkspaceDO wakes on next_run_at to create items automatically.

import { computeNextRunAt, parseRecurrenceText, type TRecurrenceFrequency, type TRow } from "@incursion/edge-sync";
import { notFound, one, route, rows, write } from "./router";
import { bodyOf, scope, type TScope } from "./scope";
import { EdgeHttpError } from "./session";

const P = "/api/workspaces/:slug/projects/:projectId";
const MEMBER = 15;

const checkProjectMember = async (s: TScope, projectId: string) => {
  const membership = await one(
    s.copy,
    "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    s.me.id
  );
  if (Number(membership?.role ?? 0) < MEMBER) {
    throw new EdgeHttpError(403, { detail: "Project membership required." });
  }
};

const parseList = (raw: unknown): string[] => {
  if (Array.isArray(raw)) return raw.map(String);
  try {
    const parsed = JSON.parse(String(raw ?? "[]")) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const toRecurring = (row: TRow) => ({
  id: String(row.id),
  project_id: String(row.project_id),
  name: String(row.name),
  description_html: String(row.description_html ?? ""),
  priority: String(row.priority ?? "none"),
  state_id: row.state_id ? String(row.state_id) : null,
  assignee_ids: parseList(row.assignee_ids),
  label_ids: parseList(row.label_ids),
  frequency: String(row.frequency) as TRecurrenceFrequency,
  interval: Number(row.interval ?? 1),
  day_of_week: row.day_of_week === null || row.day_of_week === undefined ? null : Number(row.day_of_week),
  day_of_month: row.day_of_month === null || row.day_of_month === undefined ? null : Number(row.day_of_month),
  next_run_at: Number(row.next_run_at),
  last_run_at: row.last_run_at === null || row.last_run_at === undefined ? null : Number(row.last_run_at),
  enabled: row.enabled === 1 || row.enabled === true,
  created_by: String(row.created_by),
  created_at: new Date(Number(row.created_at) * 1000).toISOString(),
});

route("GET", `${P}/recurring-items`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectMember(s, projectId!);
  const list = await rows(
    s.copy,
    "SELECT * FROM recurring_work_items WHERE project_id = ? ORDER BY created_at DESC",
    projectId!
  );
  return { items: list.map(toRecurring) };
});

route("POST", `${P}/recurring-items`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectMember(s, projectId!);
  const body = bodyOf(request.body);
  const phrase = typeof body.phrase === "string" ? body.phrase.trim() : "";

  let name = typeof body.name === "string" ? body.name.trim().slice(0, 255) : "";
  let frequency = typeof body.frequency === "string" ? (body.frequency as TRecurrenceFrequency) : undefined;
  let interval = typeof body.interval === "number" ? Math.max(1, Math.min(52, Math.floor(body.interval))) : 1;
  let day_of_week = typeof body.day_of_week === "number" ? body.day_of_week : null;
  let day_of_month = typeof body.day_of_month === "number" ? body.day_of_month : null;
  let next_run_at: number | undefined;

  if (phrase) {
    const parsed = parseRecurrenceText(phrase);
    if (!parsed) {
      throw new EdgeHttpError(400, {
        detail: 'Try formats like "every Monday: standup notes" or "every month on the 1st: billing check".',
      });
    }
    name = parsed.name;
    frequency = parsed.frequency;
    interval = parsed.interval;
    day_of_week = parsed.day_of_week;
    day_of_month = parsed.day_of_month;
    next_run_at = parsed.next_run_at;
  }

  if (!name) throw new EdgeHttpError(400, { detail: "A title is required." });
  if (!frequency || !["daily", "weekly", "monthly"].includes(frequency)) {
    throw new EdgeHttpError(400, { detail: "Frequency must be daily, weekly, or monthly." });
  }
  next_run_at ??= computeNextRunAt({ frequency, interval, day_of_week, day_of_month });

  const id = context.newId();
  const priority =
    typeof body.priority === "string" && ["urgent", "high", "medium", "low", "none"].includes(body.priority)
      ? body.priority
      : "none";

  await write(context, s.copy, "recurring_work_item", "create", id, {
    project_id: projectId!,
    name,
    description_html: typeof body.description_html === "string" ? body.description_html : "",
    priority,
    state_id: typeof body.state_id === "string" && body.state_id ? body.state_id : null,
    assignee_ids: Array.isArray(body.assignee_ids) ? body.assignee_ids.map(String) : [],
    label_ids: Array.isArray(body.label_ids) ? body.label_ids.map(String) : [],
    frequency,
    interval,
    day_of_week,
    day_of_month,
    next_run_at,
    enabled: body.enabled === false ? 0 : 1,
  });

  const created = await one(s.copy, "SELECT * FROM recurring_work_items WHERE id = ?", id);
  return created ? toRecurring(created) : notFound("recurring_work_item");
});

route("PATCH", `${P}/recurring-items/:ruleId`, async (request, context, { slug, projectId, ruleId }) => {
  const s = await scope(context, slug!);
  await checkProjectMember(s, projectId!);
  const existing = await one(
    s.copy,
    "SELECT * FROM recurring_work_items WHERE id = ? AND project_id = ?",
    ruleId!,
    projectId!
  );
  if (!existing) return notFound("recurring_work_item");

  const body = bodyOf(request.body);
  const fields: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) fields.name = body.name.trim().slice(0, 255);
  if (typeof body.description_html === "string") fields.description_html = body.description_html;
  if (typeof body.priority === "string" && ["urgent", "high", "medium", "low", "none"].includes(body.priority)) {
    fields.priority = body.priority;
  }
  if ("enabled" in body) fields.enabled = body.enabled ? 1 : 0;
  if (typeof body.frequency === "string" && ["daily", "weekly", "monthly"].includes(body.frequency)) {
    fields.frequency = body.frequency;
  }
  if (typeof body.interval === "number") fields.interval = Math.max(1, Math.min(52, Math.floor(body.interval)));
  if ("day_of_week" in body) fields.day_of_week = typeof body.day_of_week === "number" ? body.day_of_week : null;
  if ("day_of_month" in body) fields.day_of_month = typeof body.day_of_month === "number" ? body.day_of_month : null;

  if ("frequency" in fields || "interval" in fields || "day_of_week" in fields || "day_of_month" in fields) {
    fields.next_run_at = computeNextRunAt({
      frequency: (fields.frequency ?? existing.frequency) as TRecurrenceFrequency,
      interval: Number(fields.interval ?? existing.interval ?? 1),
      day_of_week: ("day_of_week" in fields ? fields.day_of_week : existing.day_of_week) as number | null,
      day_of_month: ("day_of_month" in fields ? fields.day_of_month : existing.day_of_month) as number | null,
    });
  }

  if (Object.keys(fields).length > 0) {
    await write(context, s.copy, "recurring_work_item", "update", ruleId!, fields);
  }
  const updated = await one(s.copy, "SELECT * FROM recurring_work_items WHERE id = ?", ruleId!);
  return updated ? toRecurring(updated) : notFound("recurring_work_item");
});

route("DELETE", `${P}/recurring-items/:ruleId`, async (_r, context, { slug, projectId, ruleId }) => {
  const s = await scope(context, slug!);
  await checkProjectMember(s, projectId!);
  const existing = await one(
    s.copy,
    "SELECT id FROM recurring_work_items WHERE id = ? AND project_id = ?",
    ruleId!,
    projectId!
  );
  if (!existing) return notFound("recurring_work_item");
  await write(context, s.copy, "recurring_work_item", "delete", ruleId!, {});
  return { ok: true };
});
