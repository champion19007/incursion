// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Doc content. Each page's document is a Yjs document (the editor is Tiptap on Yjs). The
// server keeps it as one merged update in page_contents, never in the synced copy, and merges
// every change into it: the fallback save (a whole document) and, with the collaboration
// socket, each live edit. Merging rather than replacing means a stale save cannot erase edits.

import * as Y from "yjs";
import { pageUpdate } from "../mcp/markdown";
import { canSeeView, ROLE } from "./permissions";
import { rowOf, type TRow, type TSqlLike } from "./sync/model";
import { pageActorAccess, pageShare } from "./sync/rows";

/** At most this much document per page (merged Yjs state). */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;

export type TPageAccess = { page: TRow; canEdit: boolean };

/**
 * What someone may do with a page's document, or null when the page does not exist for them.
 * Admins and members edit docs they can see unless the doc is locked or archived, or is a private
 * doc shared with them to view; guests read.
 */
export const pageAccess = (sql: TSqlLike, userId: string, pageId: string): TPageAccess | null => {
  const page = rowOf(sql, "page", pageId);
  if (!page) return null;
  const actor = pageActorAccess(sql, userId, page);
  if (!actor) return null;
  const isOwner = page.owned_by === userId;
  const share = pageShare(page, userId);
  if (!canSeeView(actor.role, actor.guestViewAll, page.access === 0, isOwner || !!share)) {
    return null;
  }
  // A private doc is edited by its owner and those it was shared with to edit.
  const mayWrite = page.access === 0 || isOwner || share === "edit";
  const canEdit = actor.role >= ROLE.MEMBER && mayWrite && page.is_locked !== 1 && page.archived_at === null;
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

/**
 * The document to open. One made with only a name (the "Create page" window, the API) has no title
 * in its document yet and would open as "Untitled", so the name is put there first.
 */
export const openPageState = (sql: SqlStorage, page: TRow, nowSeconds: number): Uint8Array | null => {
  const pageId = String(page.id);
  const state = readPageState(sql, pageId);
  const name = String(page.name ?? "").trim();
  if (!name) return state;
  const doc = new Y.Doc();
  if (state) Y.applyUpdate(doc, state);
  const title = doc.getXmlFragment("title").toString();
  if (title.replace(/<\/?(heading|paragraph)\b[^>]*>/g, "").trim()) return state;
  return mergePageState(sql, pageId, pageUpdate(state, { title: name }), nowSeconds);
};

/** Removes documents and history whose page or work item is gone (deleted, or its project deleted). */
export const dropOrphanContents = (sql: SqlStorage) => {
  sql.exec("DELETE FROM page_contents WHERE page_id NOT IN (SELECT id FROM pages)");
  for (const table of ["page_versions", "page_comments", "page_views", "published_pages", "page_follows"]) {
    sql.exec(`DELETE FROM ${table} WHERE page_id NOT IN (SELECT id FROM pages)`);
  }
  sql.exec("DELETE FROM description_versions WHERE work_item_id NOT IN (SELECT id FROM work_items)");
};

/** Minimum interval between auto-saved versions for a page (5 minutes). */
export const DOC_VERSION_INTERVAL_SECONDS = 5 * 60;

export type TPageVersionRow = {
  id: string;
  page_id: string;
  project_id: string | null;
  state: ArrayBuffer;
  description_html: string;
  owned_by: string;
  created_at: number;
};

const bytesToBase64 = (bytes: Uint8Array) => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

const toVersionObject = (row: Omit<TPageVersionRow, "state"> & { state?: ArrayBuffer }) => {
  const isoDate = new Date(row.created_at * 1000).toISOString();
  return {
    id: row.id,
    page: row.page_id,
    project_id: row.project_id,
    description_html: row.description_html,
    description_binary: row.state ? bytesToBase64(new Uint8Array(row.state)) : undefined,
    owned_by: row.owned_by,
    created_by: row.owned_by,
    updated_by: row.owned_by,
    created_at: isoDate,
    updated_at: isoDate,
    last_saved_at: isoDate,
    deleted_at: null,
  };
};

/**
 * Stores a snapshot of page_contents.state at most every N minutes of editing.
 * Returns the version id if a snapshot was created, or null if skipped.
 */
export const maybeRecordPageVersion = (
  sql: SqlStorage,
  pageId: string,
  projectId: string | null,
  actorId: string,
  state: Uint8Array,
  html: string,
  nowSeconds: number,
  minIntervalSeconds = DOC_VERSION_INTERVAL_SECONDS
): string | null => {
  const last = sql
    .exec<{ created_at: number; state: ArrayBuffer }>(
      "SELECT created_at, state FROM page_versions WHERE page_id = ? ORDER BY created_at DESC LIMIT 1",
      pageId
    )
    .toArray()[0];

  if (last) {
    if (nowSeconds - last.created_at < minIntervalSeconds) return null;
    const lastBytes = new Uint8Array(last.state);
    if (lastBytes.byteLength === state.byteLength && lastBytes.every((b, i) => b === state[i])) {
      return null;
    }
  }

  const id = crypto.randomUUID();
  sql.exec(
    `INSERT INTO page_versions (id, page_id, project_id, state, description_html, owned_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    pageId,
    projectId,
    state,
    html,
    actorId,
    nowSeconds
  );
  return id;
};

/** Lists all versions of a page, newest first. */
export const listPageVersions = (sql: SqlStorage, pageId: string) => {
  const rows = sql
    .exec<Omit<TPageVersionRow, "state">>(
      "SELECT id, page_id, project_id, description_html, owned_by, created_at FROM page_versions WHERE page_id = ? ORDER BY created_at DESC",
      pageId
    )
    .toArray();
  return rows.map((r) => toVersionObject(r));
};

/** Reads a single version of a page, including its state and binary. */
export const readPageVersion = (sql: SqlStorage, pageId: string, versionId: string) => {
  const row = sql
    .exec<TPageVersionRow>(
      "SELECT id, page_id, project_id, state, description_html, owned_by, created_at FROM page_versions WHERE page_id = ? AND id = ?",
      pageId,
      versionId
    )
    .toArray()[0];
  return row ? { ...toVersionObject(row), rawState: new Uint8Array(row.state) } : null;
};

/**
 * The edit that turns the current document into an earlier version. It is made on top of the current
 * document: replacing the stored bytes would not last, as open editors merge their copy back in.
 */
export const restoreUpdate = (current: Uint8Array | null, version: Uint8Array): Uint8Array => {
  const doc = new Y.Doc();
  if (current) Y.applyUpdate(doc, current);
  const old = new Y.Doc();
  Y.applyUpdate(old, version);
  const before = Y.encodeStateVector(doc);
  const content = doc.getXmlFragment("default");
  // XmlHook is a third kind Yjs allows; the editor makes elements and text only.
  const blocks = old.getXmlFragment("default").toArray() as (Y.XmlElement | Y.XmlText)[];
  doc.transact(() => {
    content.delete(0, content.length);
    content.insert(
      0,
      blocks.map((block) => block.clone())
    );
  });
  return Y.encodeStateAsUpdate(doc, before);
};

/**
 * Derives a simple HTML preview from a Yjs document (for pages.description_html).
 * Tiptap stores content in the default XmlFragment; tests or simple clients may use Y.Text.
 */
export const yDocToPreviewHtml = (doc: Y.Doc): string | null => {
  const fragment = doc.getXmlFragment("default");
  if (fragment.length > 0) {
    const raw = fragment.toString();
    const html = raw
      .replace(/<paragraph\b[^>]*>/gi, "<p>")
      .replace(/<\/paragraph>/gi, "</p>")
      .replace(/<heading\b[^>]*level="(\d+)"[^>]*>/gi, "<h$1>")
      .replace(/<heading\b[^>]*>/gi, "<h1>")
      .replace(/<\/heading>/gi, "</h1>")
      .replace(/<bullet_list\b[^>]*>/gi, "<ul>")
      .replace(/<\/bullet_list>/gi, "</ul>")
      .replace(/<ordered_list\b[^>]*>/gi, "<ol>")
      .replace(/<\/ordered_list>/gi, "</ol>")
      .replace(/<list_item\b[^>]*>/gi, "<li>")
      .replace(/<\/list_item>/gi, "</li>")
      .replace(/<blockquote\b[^>]*>/gi, "<blockquote>")
      .replace(/<\/blockquote>/gi, "</blockquote>")
      .replace(/<code_block\b[^>]*>/gi, "<pre><code>")
      .replace(/<\/code_block>/gi, "</code></pre>");
    return html || "<p></p>";
  }
  for (const [key] of doc.share) {
    if (key === "default") continue;
    const text = doc.getText(key).toString();
    if (text.length > 0) {
      return `<p>${text}</p>`;
    }
  }
  return null;
};
