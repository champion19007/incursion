/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TRow } from "@incursion/edge-sync";
import { iso } from "./mappers";
import { notFound, one, route, rows, type TEdgeContext, write } from "./router";
import { bodyOf, scope, type TScope } from "./scope";
import { EdgeHttpError } from "./session";

// Reactions
// Emoji reactions on work items and their comments: one per person and emoji, removed only by
// that person (apps/edge: sync/model.ts, "reaction").

const toReaction = (row: TRow, workspaceId: string) => ({
  id: String(row.id),
  actor: String(row.user_id),
  issue: String(row.work_item_id),
  comment: row.comment_id === null ? undefined : String(row.comment_id),
  reaction: String(row.reaction),
  workspace: workspaceId,
  project: String(row.project_id),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
  // The UI shows the name from its member list; this is only its fallback.
  display_name: "",
});

/** The emoji reactions on one work item or comment, oldest first. */
export async function reactionsOf(s: TScope, where: string, id: string) {
  const list = await rows(s.copy, `SELECT * FROM reactions WHERE ${where} ORDER BY created_at, id`, id);
  return list.map((row) => toReaction(row, s.workspace.id));
}

const addReaction = async (context: TEdgeContext, s: TScope, body: unknown, target: Record<string, unknown>) => {
  const reaction = bodyOf(body).reaction;
  if (typeof reaction !== "string" || !reaction) throw new EdgeHttpError(400, { error: "reaction_required" });
  const id = context.newId();
  await write(context, s.copy, "reaction", "create", id, { ...target, reaction });
  const row = await one(s.copy, "SELECT * FROM reactions WHERE id = ?", id);
  return row ? toReaction(row, s.workspace.id) : notFound("reaction");
};

/** Removes the signed-in person's own reaction (by emoji, not by id). */
const removeReaction = async (context: TEdgeContext, s: TScope, where: string, id: string, reaction: string) => {
  const own = await one(
    s.copy,
    `SELECT id FROM reactions WHERE ${where} AND user_id = ? AND reaction = ?`,
    id,
    s.me.id,
    decodeURIComponent(reaction)
  );
  if (!own) return notFound("reaction");
  await write(context, s.copy, "reaction", "delete", String(own.id));
  return null;
};

const ITEM_REACTIONS = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/reactions";
route("GET", ITEM_REACTIONS, async (_r, context, { slug, issueId }) =>
  reactionsOf(await scope(context, slug!), "work_item_id = ? AND comment_id IS NULL", issueId!)
);
route("POST", ITEM_REACTIONS, async (request, context, { slug, issueId }) =>
  addReaction(context, await scope(context, slug!), request.body, { work_item_id: issueId })
);
route("DELETE", `${ITEM_REACTIONS}/:reaction`, async (_r, context, { slug, issueId, reaction }) =>
  removeReaction(context, await scope(context, slug!), "work_item_id = ? AND comment_id IS NULL", issueId!, reaction!)
);

const COMMENT_REACTIONS = "/api/workspaces/:slug/projects/:projectId/comments/:commentId/reactions";
route("GET", COMMENT_REACTIONS, async (_r, context, { slug, commentId }) =>
  reactionsOf(await scope(context, slug!), "comment_id = ?", commentId!)
);
route("POST", COMMENT_REACTIONS, async (request, context, { slug, commentId }) => {
  const s = await scope(context, slug!);
  const comment = await one(s.copy, "SELECT work_item_id FROM comments WHERE id = ?", commentId);
  if (!comment) return notFound("comment");
  return addReaction(context, s, request.body, { work_item_id: comment.work_item_id, comment_id: commentId });
});
route("DELETE", `${COMMENT_REACTIONS}/:reaction`, async (_r, context, { slug, commentId, reaction }) =>
  removeReaction(context, await scope(context, slug!), "comment_id = ?", commentId!, reaction!)
);
