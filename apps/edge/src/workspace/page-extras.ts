// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What a doc has beside its text: comments, who read and follows it, who wrote it, a public copy.
// Server only (migration 58), reached through REST; visibility is the page's own (pageAccess).

import * as Y from "yjs";
import { fail, ok, type TResult } from "../sql";
import { escapeHtml } from "../public-board";
import { pageAccess, readPageState } from "./pages";

export const MAX_COMMENT_LENGTH = 5000;
/** Public page addresses: hard to guess, safe in a URL. */
export const PAGE_ANCHOR = /^[0-9a-f]{32}$/;

export type TPageExtras = {
  can_edit: boolean;
  following: boolean;
  comments: { id: string; body: string; created_by: string; created_at: number }[];
  published: { anchor: string; published_at: number } | null;
  views: { total: number; unique: number; viewers: { user_id: string; views: number; last_viewed_at: number }[] };
  contributors: { user_id: string; last_edited_at: number }[];
  nested_pages: number;
};

/** Who has viewed a doc, and the rest of what its side panel shows. */
export const pageExtras = (sql: SqlStorage, actorId: string, pageId: string): TResult<TPageExtras> => {
  const access = pageAccess(sql, actorId, pageId);
  if (!access) return fail(404, "page_not_found");
  const viewers = sql
    .exec<{ user_id: string; views: number; last_viewed_at: number }>(
      "SELECT user_id, views, last_viewed_at FROM page_views WHERE page_id = ? ORDER BY last_viewed_at DESC",
      pageId
    )
    .toArray();
  // Whoever saved a version edited the page; the owner wrote it even before the first version.
  const contributors = sql
    .exec<{ user_id: string; last_edited_at: number }>(
      `SELECT user_id, max(at) AS last_edited_at FROM (
         SELECT owned_by AS user_id, created_at AS at FROM page_versions WHERE page_id = ?
         UNION ALL SELECT owned_by, created_at FROM pages WHERE id = ?
       ) GROUP BY user_id ORDER BY last_edited_at DESC`,
      pageId,
      pageId
    )
    .toArray();
  const published = sql
    .exec<{ anchor: string; created_at: number }>(
      "SELECT anchor, created_at FROM published_pages WHERE page_id = ?",
      pageId
    )
    .toArray()[0];
  return ok({
    can_edit: access.canEdit,
    following:
      sql.exec("SELECT 1 FROM page_follows WHERE page_id = ? AND user_id = ?", pageId, actorId).toArray().length > 0,
    comments: sql
      .exec<TPageExtras["comments"][number]>(
        "SELECT id, body, created_by, created_at FROM page_comments WHERE page_id = ? ORDER BY created_at, rowid",
        pageId
      )
      .toArray(),
    published: published ? { anchor: published.anchor, published_at: published.created_at } : null,
    views: { total: viewers.reduce((sum, row) => sum + row.views, 0), unique: viewers.length, viewers },
    contributors,
    nested_pages: Number(sql.exec("SELECT count(*) AS n FROM pages WHERE parent_id = ?", pageId).one().n),
  });
};

/** Counts one opening of the page by this reader. */
export const recordPageView = (sql: SqlStorage, actorId: string, pageId: string, at: number): TResult<null> => {
  if (!pageAccess(sql, actorId, pageId)) return fail(404, "page_not_found");
  sql.exec(
    `INSERT INTO page_views (page_id, user_id, views, last_viewed_at) VALUES (?, ?, 1, ?)
     ON CONFLICT (page_id, user_id) DO UPDATE SET views = views + 1, last_viewed_at = excluded.last_viewed_at`,
    pageId,
    actorId,
    at
  );
  return ok(null);
};

/** Anyone who can read a doc may follow it, to find it again under Docs > Following. */
export const setPageFollow = (
  sql: SqlStorage,
  actorId: string,
  pageId: string,
  follow: boolean,
  at: number
): TResult<null> => {
  if (!pageAccess(sql, actorId, pageId)) return fail(404, "page_not_found");
  if (follow) {
    sql.exec("INSERT OR IGNORE INTO page_follows (page_id, user_id, created_at) VALUES (?, ?, ?)", pageId, actorId, at);
  } else {
    sql.exec("DELETE FROM page_follows WHERE page_id = ? AND user_id = ?", pageId, actorId);
  }
  return ok(null);
};

/** The docs this person follows and can still read, newest follow first. */
export const followedPages = (sql: SqlStorage, actorId: string): string[] =>
  sql
    .exec<{ page_id: string }>("SELECT page_id FROM page_follows WHERE user_id = ? ORDER BY created_at DESC", actorId)
    .toArray()
    .map((row) => row.page_id)
    .filter((pageId) => pageAccess(sql, actorId, pageId) !== null);

/** The docs this person opened, last opened first: Docs > Home's "Recently viewed". */
export const viewedPages = (sql: SqlStorage, actorId: string, limit = 50) =>
  sql
    .exec<{ page_id: string; last_viewed_at: number }>(
      "SELECT page_id, last_viewed_at FROM page_views WHERE user_id = ? ORDER BY last_viewed_at DESC",
      actorId
    )
    .toArray()
    .filter((row) => pageAccess(sql, actorId, row.page_id) !== null)
    .slice(0, limit);

/** Anyone who can read a page may comment on it, unless it is archived. Comments are plain text. */
export const addPageComment = (
  sql: SqlStorage,
  actorId: string,
  pageId: string,
  input: Record<string, unknown>,
  id: string,
  at: number
): TResult<{ id: string }> => {
  const access = pageAccess(sql, actorId, pageId);
  if (!access) return fail(404, "page_not_found");
  if (access.page.archived_at !== null) return fail(400, "page_archived");
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body || body.length > MAX_COMMENT_LENGTH) return fail(400, "invalid_body");
  sql.exec(
    "INSERT INTO page_comments (id, page_id, body, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
    id,
    pageId,
    body,
    actorId,
    at
  );
  return ok({ id });
};

/** People delete their own comments only. */
export const deletePageComment = (
  sql: SqlStorage,
  actorId: string,
  pageId: string,
  commentId: string
): TResult<null> => {
  if (!pageAccess(sql, actorId, pageId)) return fail(404, "page_not_found");
  const comment = sql
    .exec<{ created_by: string }>(
      "SELECT created_by FROM page_comments WHERE id = ? AND page_id = ?",
      commentId,
      pageId
    )
    .toArray()[0];
  if (!comment) return fail(404, "comment_not_found");
  if (comment.created_by !== actorId) return fail(403, "not_your_comment");
  sql.exec("DELETE FROM page_comments WHERE id = ?", commentId);
  return ok(null);
};

/**
 * Publishes the page at a public address, or takes it down. Editors only, and never a private
 * page: its readers were chosen one by one.
 */
export const setPagePublished = (
  sql: SqlStorage,
  actorId: string,
  pageId: string,
  publish: boolean,
  anchor: string,
  at: number
): TResult<{ anchor: string | null }> => {
  const access = pageAccess(sql, actorId, pageId);
  if (!access) return fail(404, "page_not_found");
  if (!access.canEdit) return fail(403, "cannot_edit_page");
  if (!publish) {
    sql.exec("DELETE FROM published_pages WHERE page_id = ?", pageId);
    return ok({ anchor: null });
  }
  if (access.page.access !== 0) return fail(400, "private_page");
  const existing = sql
    .exec<{ anchor: string }>("SELECT anchor FROM published_pages WHERE page_id = ?", pageId)
    .toArray()[0];
  if (existing) return ok({ anchor: existing.anchor });
  sql.exec(
    "INSERT INTO published_pages (page_id, anchor, created_by, created_at) VALUES (?, ?, ?, ?)",
    pageId,
    anchor,
    actorId,
    at
  );
  return ok({ anchor });
};

const BLOCKS: Record<string, string> = {
  paragraph: "p",
  bulletList: "ul",
  bullet_list: "ul",
  orderedList: "ol",
  ordered_list: "ol",
  listItem: "li",
  list_item: "li",
  taskList: "ul",
  taskItem: "li",
  blockquote: "blockquote",
  codeBlock: "pre",
  code_block: "pre",
  table: "table",
  tableRow: "tr",
  tableCell: "td",
  tableHeader: "th",
};
const VOID: Record<string, string> = { horizontalRule: "<hr>", hardBreak: "<br>" };
const MARKS: [mark: string, tag: string][] = [
  ["bold", "strong"],
  ["italic", "em"],
  ["underline", "u"],
  ["strike", "s"],
  ["code", "code"],
];

/**
 * The page as HTML for the public copy, built from the document itself: every text escaped, only
 * the tags above, no attributes but an http(s) link's address. Images and embeds are left out.
 */
export const publicPageHtml = (doc: Y.Doc): string => {
  const render = (node: Y.XmlElement | Y.XmlText | Y.XmlHook): string => {
    if (node instanceof Y.XmlText) {
      return (node.toDelta() as { insert: unknown; attributes?: Record<string, { href?: unknown }> }[])
        .map(({ insert, attributes = {} }) => {
          if (typeof insert !== "string") return "";
          let text = escapeHtml(insert);
          for (const [mark, tag] of MARKS) if (attributes[mark]) text = `<${tag}>${text}</${tag}>`;
          const href = attributes.link?.href;
          if (typeof href === "string" && /^https?:\/\//i.test(href))
            text = `<a href="${escapeHtml(href)}" rel="nofollow noopener">${text}</a>`;
          return text;
        })
        .join("");
    }
    if (!(node instanceof Y.XmlElement)) return "";
    if (VOID[node.nodeName]) return VOID[node.nodeName];
    const inner = node.toArray().map(render).join("");
    const level = Number(node.getAttribute("level"));
    const tag =
      node.nodeName === "heading"
        ? `h${Math.min(Math.max(Number.isInteger(level) ? level : 1, 1), 6)}`
        : BLOCKS[node.nodeName];
    if (!tag) return inner;
    return tag === "pre" ? `<pre><code>${inner}</code></pre>` : `<${tag}>${inner}</${tag}>`;
  };
  return doc.getXmlFragment("default").toArray().map(render).join("");
};

/** A published page's title and public HTML, or null when it is not (or no longer) public. */
export const publishedPage = (sql: SqlStorage, anchor: string): { name: string; html: string } | null => {
  const row = sql
    .exec<{ id: string; name: string; access: number; archived_at: number | null }>(
      `SELECT p.id, p.name, p.access, p.archived_at FROM published_pages pp JOIN pages p ON p.id = pp.page_id
       WHERE pp.anchor = ?`,
      anchor
    )
    .toArray()[0];
  // Made private or archived after publishing: the public copy goes dark with it.
  if (!row || row.access !== 0 || row.archived_at !== null) return null;
  const doc = new Y.Doc();
  const state = readPageState(sql, row.id);
  if (state) Y.applyUpdate(doc, state);
  return { name: row.name || "Untitled", html: publicPageHtml(doc) };
};
