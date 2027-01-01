/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Full-text search over the browser's synced copy (SQLite FTS5). The copy holds only what this
// user may see, so search needs no permission checks and costs the server nothing; it also
// works offline. The index is derived data: rebuilt from the copy when it changed since the
// last search, never synced.

import type { TRow } from "@incursion/edge-sync";

export type TRun = (sql: string, ...bindings: unknown[]) => TRow[];

export type TSearchKind = "project" | "work_item" | "page" | "cycle" | "module" | "view";

export type TSearchHit = { kind: TSearchKind; id: string; project_id: string | null };

/** Creates the search index if this copy has none. */
export const ensureSearchIndex = (run: TRun) => {
  // unicode61 with diacritics removed: "cafe" finds "Café".
  run(`CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
    kind UNINDEXED, entity_id UNINDEXED, project_id UNINDEXED, title, body,
    tokenize = 'unicode61 remove_diacritics 2'
  )`);
};

const stripHtml = (html: unknown) =>
  String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

/** Replaces the index with the copy's current rows. */
export const rebuildSearchIndex = (run: TRun) => {
  ensureSearchIndex(run);
  const add = (kind: TSearchKind, id: unknown, projectId: unknown, title: string, body = "") =>
    run(
      "INSERT INTO search_index (kind, entity_id, project_id, title, body) VALUES (?, ?, ?, ?, ?)",
      kind,
      String(id),
      projectId === null || projectId === undefined ? null : String(projectId),
      title,
      body
    );
  run("BEGIN");
  try {
    run("DELETE FROM search_index");
    for (const p of run("SELECT id, name, identifier, description FROM projects")) {
      add("project", p.id, p.id, `${String(p.identifier)} ${String(p.name)}`, String(p.description ?? ""));
    }
    for (const w of run(
      `SELECT w.id, w.project_id, w.sequence_id, w.name, w.description_html, p.identifier
       FROM work_items w JOIN projects p ON p.id = w.project_id WHERE w.archived_at IS NULL`
    )) {
      // "LCH-12" is searchable as written: the tokenizer splits it into "lch" and "12".
      add(
        "work_item",
        w.id,
        w.project_id,
        `${String(w.identifier)}-${String(w.sequence_id)} ${String(w.name)}`,
        stripHtml(w.description_html)
      );
    }
    for (const d of run("SELECT id, project_id, name, description_html FROM pages WHERE archived_at IS NULL")) {
      add("page", d.id, d.project_id, String(d.name), stripHtml(d.description_html));
    }
    for (const [kind, table] of [
      ["cycle", "cycles"],
      ["module", "modules"],
      ["view", "views"],
    ] as const) {
      for (const row of run(`SELECT id, project_id, name, description FROM ${table}`)) {
        add(kind, row.id, row.project_id, String(row.name), String(row.description ?? ""));
      }
    }
    run("COMMIT");
  } catch (error) {
    // SQLite may have rolled back already; its first error is the one that says what went wrong.
    try {
      run("ROLLBACK");
    } catch {
      // Nothing left to roll back.
    }
    throw error;
  }
};

/**
 * What the user typed, as an FTS5 query: every word must match, each as a prefix, so "lau pl"
 * finds "Launch plan". Words are quoted, so no input is read as FTS syntax.
 */
export const toMatchQuery = (text: string): string | null => {
  const words = text
    .split(/[^\p{L}\p{N}]+/u)
    .map((word) => word.trim())
    .filter(Boolean)
    .slice(0, 12);
  if (words.length === 0) return null;
  return words.map((word) => `"${word.replaceAll('"', '""')}"*`).join(" ");
};

/** The best matches for some words, titles before text. */
export const searchIndex = (
  run: TRun,
  text: string,
  options: { kinds?: TSearchKind[]; projectId?: string; limit?: number } = {}
): TSearchHit[] => {
  const match = toMatchQuery(text);
  if (!match) return [];
  ensureSearchIndex(run);
  const conditions = ["search_index MATCH ?"];
  const bindings: unknown[] = [match];
  if (options.kinds?.length) {
    conditions.push(`kind IN (${options.kinds.map(() => "?").join(", ")})`);
    bindings.push(...options.kinds);
  }
  if (options.projectId) {
    // Docs that belong to no project are found from every project.
    conditions.push("(project_id = ? OR (kind = 'page' AND project_id IS NULL))");
    bindings.push(options.projectId);
  }
  // Title matches rank above description matches.
  return run(
    `SELECT kind, entity_id AS id, project_id FROM search_index WHERE ${conditions.join(" AND ")}
     ORDER BY bm25(search_index, 0, 0, 0, 10.0, 1.0) LIMIT ?`,
    ...bindings,
    options.limit ?? 50
  ) as TSearchHit[];
};
