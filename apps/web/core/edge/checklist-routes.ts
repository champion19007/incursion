/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// A work item's checklist (this fork's own feature, apps/edge workspace v50), read from and
// written to the synced copy like links are.

import type { TRow } from "@plane/edge-sync";
import { iso } from "./mappers";
import { notFound, one, route, rows, write } from "./router";
import { bodyOf, scope } from "./routes";

const CHECKLIST = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/checklist-items";

const toChecklistItem = (row: TRow) => ({
  id: String(row.id),
  text: String(row.text),
  done: row.done === 1,
  sort_order: Number(row.sort_order),
  created_by: String(row.created_by),
  created_at: iso(row.created_at),
});

const itemRow = async (copy: Parameters<typeof one>[0], itemId: string) =>
  (await one(copy, "SELECT * FROM checklist_items WHERE id = ?", itemId)) ?? notFound("checklist_item");

/** The fields a request may change, in storage form. */
const changes = (body: unknown) => {
  const input = bodyOf(body);
  return {
    ...(typeof input.text === "string" ? { text: input.text } : {}),
    ...(typeof input.done === "boolean" ? { done: input.done ? 1 : 0 } : {}),
    ...(typeof input.sort_order === "number" ? { sort_order: input.sort_order } : {}),
  };
};

route("GET", CHECKLIST, async (_r, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  return (
    await rows(s.copy, "SELECT * FROM checklist_items WHERE work_item_id = ? ORDER BY sort_order, id", issueId)
  ).map(toChecklistItem);
});

route("POST", CHECKLIST, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const id = context.newId();
  await write(context, s.copy, "checklist_item", "create", id, { work_item_id: issueId, ...changes(request.body) });
  return toChecklistItem(await itemRow(s.copy, id));
});

route("PATCH", `${CHECKLIST}/:itemId`, async (request, context, { slug, itemId }) => {
  const s = await scope(context, slug!);
  const fields = changes(request.body);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "checklist_item", "update", itemId!, fields);
  return toChecklistItem(await itemRow(s.copy, itemId!));
});

route("DELETE", `${CHECKLIST}/:itemId`, async (_r, context, { slug, itemId }) => {
  const s = await scope(context, slug!);
  await itemRow(s.copy, itemId!);
  await write(context, s.copy, "checklist_item", "delete", itemId!);
  return null;
});
