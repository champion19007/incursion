/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { notFound, one, route, rows, write } from "./router";
import { bodyOf, scope } from "./scope";
import { EdgeHttpError } from "./session";
import { toItem, WORK_ITEM_SELECT } from "./work-item-routes";

// Sub-items: edge has parent links, so these are real.
const subItems = (children: ReturnType<typeof toItem>[]) => {
  const distribution: Record<string, string[]> = {
    backlog: [],
    unstarted: [],
    started: [],
    completed: [],
    cancelled: [],
  };
  for (const child of children) if (child.state__group) (distribution[child.state__group] ??= []).push(child.id);
  return { sub_issues: children, state_distribution: distribution };
};

const SUB_ITEMS = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/sub-issues";
route("GET", SUB_ITEMS, async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  return subItems((await rows(s.copy, `${WORK_ITEM_SELECT} WHERE w.parent_id = ?`, params.issueId!)).map(toItem));
});

/**
 * "Add existing work item" as sub-items: { sub_issue_ids }. Each becomes a child of this one; the
 * server refuses work items of other projects and loops (apps/edge sync/model.ts). Answers with
 * just the added items, which the screen appends to the list it has.
 */
route("POST", SUB_ITEMS, async (request, context, { slug, projectId, issueId }) => {
  const ids = bodyOf(request.body).sub_issue_ids;
  if (!Array.isArray(ids) || ids.length === 0) throw new EdgeHttpError(400, { error: "Choose work items to add." });
  const s = await scope(context, slug!);
  const unique = [...new Set(ids.map(String))];
  const found = await Promise.all(
    unique.map((id) => one(s.copy, "SELECT id FROM work_items WHERE id = ? AND project_id = ?", id, projectId))
  );
  if (found.some((row) => !row))
    throw new EdgeHttpError(400, { error: "Only work items of this project can be added as sub-items." });
  for (const id of unique)
    // oxlint-disable-next-line no-await-in-loop -- one write at a time, so a refusal stops the rest
    await write(context, s.copy, "work_item", "update", id, { parent_id: issueId });
  const marks = unique.map(() => "?").join(", ");
  return subItems((await rows(s.copy, `${WORK_ITEM_SELECT} WHERE w.id IN (${marks})`, ...unique)).map(toItem));
});

// Relations
// One stored row per pair (see apps/edge workspace schema v16): "A blocked_by B" reads on B as
// "blocking A"; duplicate and relates_to read the same from both sides.

type TRelationType = "blocking" | "blocked_by" | "duplicate" | "relates_to";
const RELATION_TYPES: readonly TRelationType[] = ["blocking", "blocked_by", "duplicate", "relates_to"];
export const I = "/api/workspaces/:slug/projects/:projectId/issues/:issueId";

/** The stored row for "this item <type> other". */
const storedRelation = (itemId: string, otherId: string, type: TRelationType) =>
  type === "blocking"
    ? { work_item_id: otherId, related_id: itemId, relation_type: "blocked_by" }
    : { work_item_id: itemId, related_id: otherId, relation_type: type };

route("GET", `${I}/issue-relation`, async (_r, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const relations = await rows(
    s.copy,
    "SELECT * FROM work_item_relations WHERE work_item_id = ? OR related_id = ? ORDER BY created_at, id",
    issueId,
    issueId
  );
  const out = Object.fromEntries(RELATION_TYPES.map((type) => [type, [] as ReturnType<typeof toItem>[]]));
  const found = await Promise.all(
    relations.map(async (relation) => {
      const mine = relation.work_item_id === issueId;
      const type =
        relation.relation_type === "blocked_by" ? (mine ? "blocked_by" : "blocking") : relation.relation_type;
      const other = await one(
        s.copy,
        `${WORK_ITEM_SELECT} WHERE w.id = ?`,
        mine ? relation.related_id : relation.work_item_id
      );
      return { type: String(type), other };
    })
  );
  // A related work item in a project this person cannot see is left out.
  for (const { type, other } of found) if (other) out[type]?.push(toItem(other));
  return out;
});

/**
 * Every "blocked by" relation touching a project's work items, keyed by work item: what blocks it
 * and what it blocks. The board's blocker badges read this once for all cards, in two queries,
 * instead of one relation read per card (and every card again after any edit).
 */
route("GET", "/api/workspaces/:slug/projects/:projectId/blockers", async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const relations = await rows(
    s.copy,
    `SELECT r.work_item_id, r.related_id FROM work_item_relations r
       WHERE r.relation_type = 'blocked_by'
         AND (r.work_item_id IN (SELECT id FROM work_items WHERE project_id = ?)
           OR r.related_id IN (SELECT id FROM work_items WHERE project_id = ?))`,
    projectId,
    projectId
  );
  const ids = [...new Set(relations.flatMap((r) => [String(r.work_item_id), String(r.related_id)]))];
  if (ids.length === 0) return {};
  // ponytail: one IN list; past SQLite's variable limit (32k) it would need chunking.
  const items = new Map(
    (await rows(s.copy, `${WORK_ITEM_SELECT} WHERE w.id IN (${ids.map(() => "?").join(", ")})`, ...ids)).map(
      (row) => [String(row.id), toItem(row)] as const
    )
  );
  const out: Record<string, { blocked_by: ReturnType<typeof toItem>[]; blocking: ReturnType<typeof toItem>[] }> = {};
  const entry = (id: string) => (out[id] ??= { blocked_by: [], blocking: [] });
  for (const relation of relations) {
    const blockedId = String(relation.work_item_id);
    const blockerId = String(relation.related_id);
    // A work item in a project this person cannot see is left out, as above.
    const blocker = items.get(blockerId);
    const blocked = items.get(blockedId);
    if (blocker) entry(blockedId).blocked_by.push(blocker);
    if (blocked) entry(blockerId).blocking.push(blocked);
  }
  return out;
});

route("POST", `${I}/issue-relation`, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const type = body.relation_type as TRelationType;
  if (!RELATION_TYPES.includes(type)) throw new EdgeHttpError(400, { relation_type: ["Choose a relation type."] });
  const others = (Array.isArray(body.issues) ? body.issues : []).map(String).filter((id) => id !== issueId);
  for (const otherId of others) {
    // oxlint-disable-next-line no-await-in-loop -- one at a time, so a refusal names the right work item
    await write(
      context,
      s.copy,
      "work_item_relation",
      "create",
      context.newId(),
      storedRelation(issueId!, otherId, type)
    );
  }
  const items = await Promise.all(others.map((otherId) => one(s.copy, `${WORK_ITEM_SELECT} WHERE w.id = ?`, otherId)));
  return items.filter((item) => item !== undefined).map(toItem);
});

route("POST", `${I}/remove-relation`, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const type = body.relation_type as TRelationType;
  const otherId = String(body.related_issue ?? "");
  const stored = storedRelation(issueId!, otherId, type);
  const symmetric = type === "duplicate" || type === "relates_to";
  const relation = await one(
    s.copy,
    `SELECT id FROM work_item_relations WHERE relation_type = ? AND
     ((work_item_id = ? AND related_id = ?) OR (? AND work_item_id = ? AND related_id = ?))`,
    stored.relation_type,
    stored.work_item_id,
    stored.related_id,
    symmetric ? 1 : 0,
    stored.related_id,
    stored.work_item_id
  );
  if (!relation) return notFound("relation");
  await write(context, s.copy, "work_item_relation", "delete", String(relation.id));
  return null;
});
