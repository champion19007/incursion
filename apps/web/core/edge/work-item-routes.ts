/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { codeHostName, type TRow } from "@incursion/edge-sync";
import { toAttachment, toLink } from "./attachment-routes";
import { isFollowing } from "./follow-routes";
import { queryWorkItems } from "./issue-query";
import type { ILocalCopy } from "./local-copy";
import { iso, toComment, toWorkItem, WORK_ITEM_FIELDS } from "./mappers";
import { reactionsOf } from "./reaction-routes";
import { notFound, one, route, rows, type TEdgeContext, write } from "./router";
import { bodyOf, fieldsFor, scope, type TScope } from "./scope";
import { EdgeHttpError, type TEdgeMember } from "./session";

// Work items

export const WORK_ITEM_SELECT = `
  SELECT w.*, s.state_group AS state_group,
    (SELECT count(*) FROM work_items c WHERE c.parent_id = w.id) AS sub_count,
    (SELECT count(*) FROM work_items c JOIN states cs ON cs.id = c.state_id
      WHERE c.parent_id = w.id AND cs.state_group = 'completed') AS sub_done_count,
    (SELECT count(*) FROM work_item_links l WHERE l.work_item_id = w.id) AS link_count,
    (SELECT count(*) FROM work_item_attachments a WHERE a.work_item_id = w.id) AS attachment_count
  FROM work_items w LEFT JOIN states s ON s.id = w.state_id`;

/** Work waiting in intake (pending, declined, snoozed or duplicate) stays out of the project's lists. */
export const OUT_OF_INTAKE = "w.id NOT IN (SELECT work_item_id FROM intake_items WHERE status IN (-2, -1, 0, 2))";

/** A row read with WORK_ITEM_SELECT, in the shape the screens read. */
export const toItem = (row: TRow) =>
  toWorkItem(row, {
    subIssuesCount: Number(row.sub_count ?? 0),
    subIssuesDoneCount: Number(row.sub_done_count ?? 0),
    stateGroup: (row.state_group as string) ?? null,
    linkCount: Number(row.link_count ?? 0),
    attachmentCount: Number(row.attachment_count ?? 0),
  });

/** A project's work items, without archived ones and those still waiting in intake. */
export const workItemsOf = async (copy: ILocalCopy, projectId: string) =>
  (
    await rows(
      copy,
      `${WORK_ITEM_SELECT} WHERE w.project_id = ? AND w.archived_at IS NULL AND ${OUT_OF_INTAKE}`,
      projectId
    )
  ).map(toItem);

/** One work item with its links, attachments and reactions. */
export const workItemView = async (s: TScope, itemId: string) => {
  const row = await one(s.copy, `${WORK_ITEM_SELECT} WHERE w.id = ?`, itemId);
  if (!row) return notFound("work_item");
  // The work item page reads its links and attachments from here.
  const [links, attachments, reactions] = await Promise.all([
    rows(s.copy, "SELECT * FROM work_item_links WHERE work_item_id = ? ORDER BY created_at, id", itemId),
    rows(s.copy, "SELECT * FROM work_item_attachments WHERE work_item_id = ? ORDER BY created_at, id", itemId),
    reactionsOf(s, "work_item_id = ? AND comment_id IS NULL", itemId),
  ]);
  return {
    ...toItem(row),
    is_subscribed: await isFollowing(s, itemId),
    issue_reactions: reactions,
    issue_attachments: attachments.map((attachment) => toAttachment(attachment, s.workspace.slug)),
    issue_link: links.map(toLink),
    issue_relation: [],
    issue_related: [],
  };
};

// Keys the UI sends on create/update that edge derives itself or does not have yet.
const WORK_ITEM_IGNORED = ["id", "project_id", "workspace", "sequence_id", "tempId", "sourceIssueId", "type_id"];

route("GET", "/api/workspaces/:slug/projects/:projectId/issues", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  return queryWorkItems(await workItemsOf(s.copy, projectId!), request.params);
});

// An old-style work item link (/projects/:id/issues/:id) asks for the item's key, then redirects.
route("GET", "/api/workspaces/:slug/projects/:projectId/issues/:issueId/meta", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  const row = await one(
    s.copy,
    "SELECT p.identifier, w.sequence_id FROM work_items w JOIN projects p ON p.id = w.project_id WHERE w.id = ? AND w.project_id = ?",
    params.issueId!,
    params.projectId!
  );
  if (!row) throw new EdgeHttpError(404, { error: "Work item not found." });
  return { project_identifier: String(row.identifier), sequence_id: String(row.sequence_id) };
});

// The Projects list's counts per project.
const toProjectCountMap = (list: Record<string, unknown>[]) =>
  new Map(list.map((r) => [String(r.pid), Number(r.n ?? 0)]));

route("GET", "/api/workspaces/:slug/project-stats", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const wanted = request.params.project_ids?.split(",").filter(Boolean);
  const projects = await rows(s.copy, "SELECT id FROM projects WHERE archived_at IS NULL");
  const ids = projects.map((p) => String(p.id)).filter((id) => !wanted || wanted.includes(id));
  if (ids.length === 0) return [];
  const [workStats, cycleCounts, moduleCounts, memberCounts] = await Promise.all([
    rows(
      s.copy,
      `SELECT w.project_id AS pid,
         count(*) AS total_issues,
         sum(CASE WHEN st.state_group = 'completed' THEN 1 ELSE 0 END) AS completed_issues
       FROM work_items w
       LEFT JOIN states st ON st.id = w.state_id
       WHERE w.archived_at IS NULL AND ${OUT_OF_INTAKE}
       GROUP BY w.project_id`
    ),
    rows(s.copy, "SELECT project_id AS pid, count(*) AS n FROM cycles WHERE archived_at IS NULL GROUP BY project_id"),
    rows(s.copy, "SELECT project_id AS pid, count(*) AS n FROM modules WHERE archived_at IS NULL GROUP BY project_id"),
    rows(s.copy, "SELECT project_id AS pid, count(*) AS n FROM project_members GROUP BY project_id"),
  ]);
  const workByProject = new Map(
    workStats.map((r) => [
      String(r.pid),
      { total: Number(r.total_issues ?? 0), completed: Number(r.completed_issues ?? 0) },
    ])
  );
  const cyclesByProject = toProjectCountMap(cycleCounts);
  const modulesByProject = toProjectCountMap(moduleCounts);
  const membersByProject = toProjectCountMap(memberCounts);
  return ids.map((id) => ({
    id,
    total_issues: workByProject.get(id)?.total ?? 0,
    completed_issues: workByProject.get(id)?.completed ?? 0,
    total_cycles: cyclesByProject.get(id) ?? 0,
    total_modules: modulesByProject.get(id) ?? 0,
    total_members: membersByProject.get(id) ?? 0,
  }));
});

// Views > All work items: every project in the synced copy, filtered like a project's list.
route("GET", "/api/workspaces/:slug/issues", async (request, context, { slug }) => {
  const s = await scope(context, slug!);
  const all = await rows(s.copy, `${WORK_ITEM_SELECT} WHERE w.archived_at IS NULL AND ${OUT_OF_INTAKE}`);
  return queryWorkItems(all.map(toItem), request.params);
});

route(
  "GET",
  "/api/workspaces/:slug/projects/:projectId/archived-issues",
  async (request, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const archived = await rows(
      s.copy,
      `${WORK_ITEM_SELECT} WHERE w.project_id = ? AND w.archived_at IS NOT NULL`,
      projectId
    );
    return queryWorkItems(archived.map(toItem), request.params);
  }
);

route("GET", "/api/workspaces/:slug/projects/:projectId/issues/list", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const wanted = new Set(
    String(request.params.issues ?? "")
      .split(",")
      .filter(Boolean)
  );
  return (await workItemsOf(s.copy, projectId!)).filter((item) => wanted.size === 0 || wanted.has(item.id));
});

route("GET", "/api/workspaces/:slug/projects/:projectId/issues/:issueId", async (_r, context, { slug, issueId }) =>
  workItemView(await scope(context, slug!), issueId!)
);

/** The work item's own page (/browse/LCH-12) finds it by project identifier and number. */
route("GET", "/api/workspaces/:slug/work-items/:key", async (_r, context, { slug, key }) => {
  const s = await scope(context, slug!);
  const [, identifier, sequence] = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(key!) ?? [];
  const found = await one(
    s.copy,
    `SELECT w.id FROM work_items w JOIN projects p ON p.id = w.project_id
     WHERE p.identifier = ? AND w.sequence_id = ?`,
    String(identifier ?? "").toUpperCase(),
    Number(sequence)
  );
  return found ? workItemView(s, String(found.id)) : notFound("work_item");
});

/** Creates a work item from the create form; used by the project list and by intake. */
export const createWorkItem = async (context: TEdgeContext, s: TScope, projectId: string, body: unknown) => {
  const fields = fieldsFor(body, WORK_ITEM_FIELDS, WORK_ITEM_IGNORED);
  // The create form sends these empty when the item goes in no cycle, module or estimate.
  if (fields.cycle_id === null) delete fields.cycle_id;
  if (fields.module_ids === null) delete fields.module_ids;
  if (fields.estimate_point === null) delete fields.estimate_point;
  const id = context.newId();
  await write(context, s.copy, "work_item", "create", id, { ...fields, project_id: projectId });
  return id;
};

route("POST", "/api/workspaces/:slug/projects/:projectId/issues", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  return workItemView(s, await createWorkItem(context, s, projectId!, request.body));
});

route("PATCH", "/api/workspaces/:slug/projects/:projectId/issues/:issueId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const fields = fieldsFor(request.body, WORK_ITEM_FIELDS, WORK_ITEM_IGNORED);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "work_item", "update", params.issueId!, fields);
  return workItemView(s, params.issueId!);
});

route("DELETE", "/api/workspaces/:slug/projects/:projectId/issues/:issueId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "work_item", "delete", params.issueId!);
  return null;
});

/** One work-item activity row (with its item and project joined) in the activity feed's shape. */
export const toActivity = (s: TScope, row: TRow, members: TEdgeMember[]) => {
  const actorId = String(row.actor_id);
  const actorName = members.find((m) => m.userId === actorId)?.displayName ?? codeHostName(actorId) ?? "";
  const at = iso(row.created_at);
  return {
    id: String(row.id),
    workspace: s.workspace.id,
    workspace_detail: { id: s.workspace.id, slug: s.workspace.slug, name: s.workspace.name },
    project: String(row.project_id),
    project_detail: {
      id: String(row.project_id),
      identifier: String(row.identifier),
      name: String(row.project_name),
    },
    issue: String(row.work_item_id),
    issue_detail: {
      id: String(row.work_item_id),
      name: String(row.item_name),
      sequence_id: Number(row.sequence_id),
    },
    actor: actorId,
    actor_detail: {
      id: actorId,
      display_name: actorName,
      first_name: actorName,
      last_name: "",
      avatar_url: "",
      is_bot: false,
    },
    created_at: at,
    updated_at: at,
    created_by: String(row.created_by),
    updated_by: String(row.created_by),
    attachments: [],
    verb: String(row.verb),
    field: row.field === null ? null : String(row.field),
    old_value: String(row.old_value ?? ""),
    new_value: String(row.new_value ?? ""),
    old_identifier: row.old_identifier === null ? null : String(row.old_identifier),
    new_identifier: row.new_identifier === null ? null : String(row.new_identifier),
    comment: undefined,
    epoch: Number(row.created_at),
    issue_comment: null,
  };
};

// Work-item history: comments and the activity the server wrote (sync/activity.ts), from the copy.
route("GET", "/api/workspaces/:slug/projects/:projectId/issues/:issueId/history", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const members = await context.api.members(params.slug!).catch(() => []);
  if (request.params.activity_type === "issue-property") {
    const activities = await rows(
      s.copy,
      `SELECT a.*, w.name AS item_name, w.sequence_id, p.identifier, p.name AS project_name
       FROM work_item_activities a JOIN work_items w ON w.id = a.work_item_id JOIN projects p ON p.id = a.project_id
       WHERE a.work_item_id = ? AND a.created_at >= ? ORDER BY a.created_at, a.id`,
      params.issueId!,
      // The feed asks only for what is newer than its last entry. Times are whole seconds, so the
      // same second is included and the store drops what it already has.
      request.params.created_at__gt ? Math.floor(Date.parse(request.params.created_at__gt) / 1000) || 0 : 0
    );
    return activities.map((row) => toActivity(s, row, members));
  }
  if (request.params.activity_type !== "issue-comment") return [];
  const comments = await rows(
    s.copy,
    "SELECT * FROM comments WHERE work_item_id = ? ORDER BY created_at, id",
    params.issueId!
  );
  const reactions = await reactionsOf(s, "work_item_id = ? AND comment_id IS NOT NULL", params.issueId!);
  return comments.map((row) => {
    const member = members.find((m) => m.userId === row.created_by);
    return toComment(row, {
      workspaceId: s.workspace.id,
      actor: member ? { id: member.userId, display_name: member.displayName } : undefined,
      reactions: reactions.filter((reaction) => reaction.comment === row.id),
    });
  });
});

const commentView = async (s: TScope, context: TEdgeContext, slug: string, commentId: string) => {
  const row = await one(s.copy, "SELECT * FROM comments WHERE id = ?", commentId);
  if (!row) return notFound("comment");
  const members = await context.api.members(slug).catch(() => []);
  const member = members.find((m) => m.userId === row.created_by);
  return toComment(row, {
    workspaceId: s.workspace.id,
    actor: member ? { id: member.userId, display_name: member.displayName } : undefined,
    reactions: await reactionsOf(s, "comment_id = ?", commentId),
  });
};

route(
  "POST",
  "/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments",
  async (request, context, params) => {
    const s = await scope(context, params.slug!);
    const body = bodyOf(request.body);
    const html = body.comment_html;
    if (typeof html !== "string" || !html.trim()) throw new EdgeHttpError(400, { error: "comment_required" });
    const parentId = typeof body.parent_id === "string" && body.parent_id ? body.parent_id : null;
    const id = context.newId();
    await write(context, s.copy, "comment", "create", id, {
      work_item_id: params.issueId,
      body_html: html,
      ...(parentId ? { parent_id: parentId } : {}),
    });
    return commentView(s, context, params.slug!, id);
  }
);

route(
  "PATCH",
  "/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments/:commentId",
  async (request, context, params) => {
    const s = await scope(context, params.slug!);
    const html = bodyOf(request.body).comment_html;
    if (typeof html === "string")
      await write(context, s.copy, "comment", "update", params.commentId!, { body_html: html });
    return commentView(s, context, params.slug!, params.commentId!);
  }
);

route(
  "DELETE",
  "/api/workspaces/:slug/projects/:projectId/issues/:issueId/comments/:commentId",
  async (_r, context, params) => {
    const s = await scope(context, params.slug!);
    await write(context, s.copy, "comment", "delete", params.commentId!);
    return null;
  }
);
