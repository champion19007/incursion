/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Home > My checklist items, read straight from the workspace's synced copy (edge backend), as
// apps/web/core/edge/checklist-routes.ts reads one work item's list. There is no API endpoint
// for "checklist items across work items", so the panel asks the copy itself.

import type { ILocalCopy } from "@/edge/local-copy";
import { rows } from "@/edge/router";

export type TOpenChecklistItem = {
  id: string;
  text: string;
  work_item_id: string;
  project_id: string;
  item_name: string;
  sequence_id: number;
  project_identifier: string;
};

/** Unchecked items on live work items that are assigned to `userId` or that they created. */
export const openChecklistItems = async (copy: ILocalCopy, userId: string): Promise<TOpenChecklistItem[]> =>
  (
    await rows(
      copy,
      `SELECT c.id, c.text, c.work_item_id, w.project_id, w.name AS item_name, w.sequence_id, p.identifier
       FROM checklist_items c
       JOIN work_items w ON w.id = c.work_item_id
       JOIN projects p ON p.id = w.project_id
       WHERE c.done = 0 AND w.archived_at IS NULL
         AND (w.created_by = ? OR EXISTS (SELECT 1 FROM json_each(w.assignee_ids) WHERE value = ?))
       ORDER BY p.identifier, w.sequence_id, c.sort_order, c.id`,
      userId,
      userId
    )
  ).map((row) => ({
    id: String(row.id),
    text: String(row.text),
    work_item_id: String(row.work_item_id),
    project_id: String(row.project_id),
    item_name: String(row.item_name),
    sequence_id: Number(row.sequence_id),
    project_identifier: String(row.identifier),
  }));
