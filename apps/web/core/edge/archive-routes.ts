/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Archiving work items and dragging their dates on the timeline, on the edge backend. Both are
// ordinary work item updates; the server checks the role and records the archive in the item's
// history (apps/edge: sync/model.ts). Shapes follow Plane's server
// (apps/api/plane/app/views/issue/archive.py, issue/base.py IssueDateEndpoint).

import { toFields, WORK_ITEM_FIELDS } from "./mappers";
import { iso } from "./planning-tools";
import { notFound, one, route, write } from "./router";
import { bodyOf, scope, workItemView, type TScope } from "./routes";
import { EdgeHttpError } from "./session";

const P = "/api/workspaces/:slug/projects/:projectId";
const ARCHIVABLE = new Set(["completed", "cancelled"]);

/** Plane archives only finished work: done or cancelled. */
const checkArchivable = async (s: TScope, projectId: string, itemId: string) => {
  const row = await one(
    s.copy,
    `SELECT w.id, s.state_group FROM work_items w LEFT JOIN states s ON s.id = w.state_id
     WHERE w.id = ? AND w.project_id = ?`,
    itemId,
    projectId
  );
  if (!row) return notFound("work_item");
  if (!ARCHIVABLE.has(String(row.state_group)))
    throw new EdgeHttpError(400, { error: "Only completed or cancelled work items can be archived." });
};

const archive = async (s: TScope, context: Parameters<typeof write>[0], projectId: string, itemIds: string[]) => {
  // Every item is checked before any is changed, so a refused batch changes nothing.
  await Promise.all(itemIds.map((itemId) => checkArchivable(s, projectId, itemId)));
  const archivedAt = Math.floor(Date.now() / 1000);
  // The server sets the exact time; this is what the screen shows until it syncs.
  for (const itemId of itemIds)
    // oxlint-disable-next-line no-await-in-loop -- one write at a time, in order
    await write(context, s.copy, "work_item", "update", itemId, { archived_at: archivedAt });
  return { archived_at: iso(archivedAt) };
};

for (const kind of ["issues", "epics"]) {
  const ITEM = `${P}/${kind}/:issueId/archive`;
  route("POST", ITEM, async (_r, context, { slug, projectId, issueId }) =>
    archive(await scope(context, slug!), context, projectId!, [issueId!])
  );
  route("DELETE", ITEM, async (_r, context, { slug, issueId }) => {
    const s = await scope(context, slug!);
    if (!(await one(s.copy, "SELECT id FROM work_items WHERE id = ?", issueId))) return notFound("work_item");
    await write(context, s.copy, "work_item", "update", issueId!, { archived_at: null });
    return null;
  });
  // An archived work item's own page.
  route("GET", ITEM, async (_r, context, { slug, issueId }) => workItemView(await scope(context, slug!), issueId!));
}

route("POST", `${P}/bulk-archive-issues`, async (request, context, { slug, projectId }) => {
  const ids = bodyOf(request.body).issue_ids;
  if (!Array.isArray(ids) || ids.length === 0) throw new EdgeHttpError(400, { error: "Choose work items to archive." });
  return archive(await scope(context, slug!), context, projectId!, [...new Set(ids.map(String))]);
});

/** Timeline drag: { updates: [{ id, start_date?, target_date? }] }. */
route("POST", `${P}/issue-dates`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const updates = bodyOf(request.body).updates;
  if (!Array.isArray(updates)) throw new EdgeHttpError(400, { error: "updates_required" });
  const changes = (updates as Record<string, unknown>[])
    .map((update) => {
      const fields: Record<string, unknown> = {};
      for (const key of ["start_date", "target_date"] as const)
        if (typeof update[key] === "string" || update[key] === null) fields[key] = update[key];
      return { id: String(update.id ?? ""), fields };
    })
    .filter((change) => Object.keys(change.fields).length > 0);
  // All items must be in this project before any date moves.
  const found = await Promise.all(
    changes.map(({ id }) => one(s.copy, "SELECT id FROM work_items WHERE id = ? AND project_id = ?", id, projectId))
  );
  if (found.some((row) => !row)) return notFound("work_item");
  for (const { id, fields } of changes)
    // oxlint-disable-next-line no-await-in-loop -- one write at a time, in order
    await write(context, s.copy, "work_item", "update", id, fields);
  return null;
});

// ---------------------------------------------------------------- projects

// Project settings > Archive: the server checks the role and sets the time.
route("POST", `${P}/archive`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  if (!(await one(s.copy, "SELECT id FROM projects WHERE id = ?", projectId))) return notFound("project");
  const archivedAt = Math.floor(Date.now() / 1000);
  await write(context, s.copy, "project", "update", projectId!, { archived_at: archivedAt });
  return { archived_at: iso(archivedAt) };
});
route("DELETE", `${P}/archive`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  if (!(await one(s.copy, "SELECT id FROM projects WHERE id = ?", projectId))) return notFound("project");
  await write(context, s.copy, "project", "update", projectId!, { archived_at: null });
  return null;
});

// ---------------------------------------------------------------- bulk delete

/** The list's bulk delete: { issue_ids }. Each item is deleted with the usual permission check. */
route("DELETE", `${P}/bulk-delete-issues`, async (request, context, { slug, projectId }) => {
  const ids = bodyOf(request.body).issue_ids;
  if (!Array.isArray(ids) || ids.length === 0) throw new EdgeHttpError(400, { error: "Choose work items to delete." });
  const s = await scope(context, slug!);
  const unique = [...new Set(ids.map(String))];
  const found = await Promise.all(
    unique.map((id) => one(s.copy, "SELECT id FROM work_items WHERE id = ? AND project_id = ?", id, projectId))
  );
  if (found.some((row) => !row)) return notFound("work_item");
  for (const id of unique)
    // oxlint-disable-next-line no-await-in-loop -- one delete at a time, so a refusal stops the rest
    await write(context, s.copy, "work_item", "delete", id);
  return { message: `${unique.length} work items deleted` };
});

// ---------------------------------------------------------------- joining public projects

/**
 * The project card's "Join": { project_ids }. Each becomes this person's own project membership
 * as a member; the server allows it only for projects open to the workspace (sync/model.ts).
 */
route("POST", "/api/users/me/workspaces/:slug/projects/invitations", async (request, context, { slug }) => {
  const ids = bodyOf(request.body).project_ids;
  if (!Array.isArray(ids) || ids.length === 0) throw new EdgeHttpError(400, { error: "Choose a project to join." });
  const s = await scope(context, slug!);
  const projectIds = [...new Set(ids.map(String))];
  const found = await Promise.all(projectIds.map((id) => one(s.copy, "SELECT id FROM projects WHERE id = ?", id)));
  if (found.some((row) => !row)) return notFound("project");
  for (const projectId of projectIds)
    // oxlint-disable-next-line no-await-in-loop -- one project at a time, so a refusal stops the rest
    await write(context, s.copy, "project_member", "create", context.newId(), {
      project_id: projectId,
      user_id: s.me.id,
      role: 15,
    });
  return { message: "Joined" };
});

// ---------------------------------------------------------------- bulk edit

/** What a list's bulk edit may change (Plane: TBulkIssueProperties). */
const BULK_FIELDS = Object.fromEntries(
  [
    "state_id",
    "priority",
    "label_ids",
    "assignee_ids",
    "start_date",
    "target_date",
    "module_ids",
    "cycle_id",
    "estimate_point",
  ].map((key) => [key, WORK_ITEM_FIELDS[key as keyof typeof WORK_ITEM_FIELDS]])
);
/** Lists gain the chosen values rather than being replaced, as the screen shows them. */
const ADDED_TO = ["label_ids", "assignee_ids", "module_ids"];

const listOf = (value: unknown) => {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

/**
 * Bulk edit from a list's selection: { issue_ids, properties }. Each work item is one ordinary
 * update, so the server checks every value and role as usual; all items are found before any
 * changes, and a refusal stops the rest.
 */
route("POST", `${P}/bulk-operation-issues`, async (request, context, { slug, projectId }) => {
  const body = bodyOf(request.body);
  const ids = body.issue_ids;
  if (!Array.isArray(ids) || ids.length === 0) throw new EdgeHttpError(400, { error: "Choose work items to change." });
  const { fields: chosen } = toFields(bodyOf(body.properties), BULK_FIELDS);
  if (Object.keys(chosen).length === 0) throw new EdgeHttpError(400, { error: "Choose what to change." });
  const s = await scope(context, slug!);
  const rows = await Promise.all(
    [...new Set(ids.map(String))].map((id) =>
      one(s.copy, "SELECT * FROM work_items WHERE id = ? AND project_id = ?", id, projectId)
    )
  );
  if (rows.some((row) => !row)) return notFound("work_item");
  for (const row of rows) {
    const fields: Record<string, unknown> = { ...chosen };
    for (const key of ADDED_TO) {
      const added = fields[key];
      if (Array.isArray(added)) fields[key] = [...new Set([...listOf(row![key]), ...added.map(String)])];
    }
    // oxlint-disable-next-line no-await-in-loop -- one write at a time, so a refusal stops the rest
    await write(context, s.copy, "work_item", "update", String(row!.id), fields);
  }
  return null;
});

// ---------------------------------------------------------------- watch level

/** My watch level in a project: involved (the default), all activity, or none (Taiga). */
const WATCH = `${P}/watch`;
route("GET", WATCH, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const row = await one(
    s.copy,
    "SELECT watch_level FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    s.me.id
  );
  if (!row) return notFound("project_member");
  return { watch_level: String(row.watch_level ?? "involved") };
});
route("PATCH", WATCH, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const row = await one(
    s.copy,
    "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    s.me.id
  );
  if (!row) return notFound("project_member");
  const level = String(bodyOf(request.body).watch_level ?? "");
  if (!["involved", "all", "none"].includes(level)) {
    throw new EdgeHttpError(400, { error: "Choose involved, all or none." });
  }
  await write(context, s.copy, "project_member", "update", String(row.id), { watch_level: level });
  return { watch_level: level };
});
