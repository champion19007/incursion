// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Doc content. Each page's document is a Yjs document (Plane's editor is Tiptap on Yjs). The
// server keeps it as one merged update in page_contents, never in the synced copy, and merges
// every change into it: the fallback save (a whole document) and, with the collaboration
// socket, each live edit. Merging rather than replacing means a stale save cannot erase edits.

import * as Y from "yjs";
import { canSeeView, ROLE, type TRole } from "./permissions";
import { projectRole, rowOf, type TRow, type TSqlLike } from "./sync/model";

/** At most this much document per page (merged Yjs state). */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;

export type TPageAccess = { page: TRow; canEdit: boolean };

/**
 * What someone may do with a page's document, or null when the page does not exist for them.
 * Admins and members edit docs they can see unless the doc is locked or archived; guests read.
 */
export const pageAccess = (sql: TSqlLike, userId: string, pageId: string): TPageAccess | null => {
  const page = rowOf(sql, "page", pageId);
  if (!page) return null;
  const projectId = String(page.project_id);
  const project = rowOf(sql, "project", projectId);
  const pr: TRole | null = projectRole(sql, userId, projectId);
  if (!canSeeView(pr, project?.guest_view_all_features === 1, page.access === 0, page.owned_by === userId)) {
    return null;
  }
  const canEdit = pr !== null && pr >= ROLE.MEMBER && page.is_locked !== 1 && page.archived_at === null;
  return { page, canEdit };
};

/** The page's document as one Yjs update, or null when nothing was saved yet. */
export const readPageState = (sql: SqlStorage, pageId: string): Uint8Array | null => {
  const row = sql
    .exec<{ state: ArrayBuffer }>("SELECT state FROM page_contents WHERE page_id = ?", pageId)
    .toArray()[0];
  return row ? new Uint8Array(row.state) : null;
};

/** Merges a Yjs update into the stored document. Returns the merged state. */
export const mergePageState = (sql: SqlStorage, pageId: string, update: Uint8Array, nowSeconds: number) => {
  // Throws on bytes that are not a Yjs update (mergeUpdates of one update returns it unread).
  Y.applyUpdate(new Y.Doc(), update);
  const current = readPageState(sql, pageId);
  const merged = current ? Y.mergeUpdates([current, update]) : update;
  if (merged.byteLength > MAX_PAGE_BYTES) throw new Error("page_too_large");
  sql.exec(
    `INSERT INTO page_contents (page_id, state, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(page_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
    pageId,
    merged,
    nowSeconds
  );
  return merged;
};

/** Removes documents whose page is gone (deleted, or its project deleted). */
export const dropOrphanContents = (sql: SqlStorage) =>
  sql.exec("DELETE FROM page_contents WHERE page_id NOT IN (SELECT id FROM pages)");
