/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IIssueCache, TCacheScope, TCachedIssue, TCachedView, TViewSkeleton } from "./types";

/** The subset of sqlite-wasm's oo1.DB used here (also satisfied by an in-memory DB in tests). */
export interface ISqlDatabase {
  exec(opts: { sql: string; bind?: unknown[] }): unknown;
  selectObjects(sql: string, bind?: unknown[]): Record<string, unknown>[];
  transaction<T>(callback: () => T): T;
}

/** Bump when the schema changes; older caches are dropped and rebuilt from the API. */
export const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS issues (
  workspace TEXT NOT NULL,
  project TEXT NOT NULL,
  id TEXT NOT NULL,
  updated_at TEXT,
  data TEXT NOT NULL,
  PRIMARY KEY (workspace, project, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sync_state (
  workspace TEXT NOT NULL,
  project TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (workspace, project, key)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS views (
  workspace TEXT NOT NULL,
  project TEXT NOT NULL,
  view_key TEXT NOT NULL,
  data TEXT NOT NULL,
  cached_at INTEGER NOT NULL,
  PRIMARY KEY (workspace, project, view_key)
) WITHOUT ROWID;
`;

const TABLES = ["issues", "sync_state", "views", "meta"];
const LAST_SYNCED_AT = "last_synced_at";
/** View snapshots kept per project; the least recently written are evicted. */
const MAX_VIEWS_PER_PROJECT = 20;

const scopeBind = (scope: TCacheScope) => [scope.workspaceSlug, scope.projectId];

const assertScope = (scope: TCacheScope) => {
  if (!scope?.workspaceSlug || !scope?.projectId) throw new Error("issue cache: workspace and project are required");
};

/** Creates the schema (dropping incompatible older versions) and returns an IIssueCache over the database. */
export const createSqliteIssueCache = (db: ISqlDatabase): IIssueCache => {
  const [{ user_version: version } = { user_version: 0 }] = db.selectObjects("PRAGMA user_version") as {
    user_version: number;
  }[];
  if (version !== SCHEMA_VERSION) {
    db.transaction(() => {
      TABLES.forEach((table) => db.exec({ sql: `DROP TABLE IF EXISTS ${table}` }));
      db.exec({ sql: SCHEMA });
      db.exec({ sql: `PRAGMA user_version = ${SCHEMA_VERSION}` });
    });
  }

  const getSyncValue = async (scope: TCacheScope, key: string) => {
    assertScope(scope);
    const [row] = db.selectObjects("SELECT value FROM sync_state WHERE workspace = ? AND project = ? AND key = ?", [
      ...scopeBind(scope),
      key,
    ]);
    return row ? String(row.value) : undefined;
  };

  const setSyncValue = async (scope: TCacheScope, key: string, value: string) => {
    assertScope(scope);
    db.exec({
      sql: "INSERT OR REPLACE INTO sync_state (workspace, project, key, value) VALUES (?, ?, ?, ?)",
      bind: [...scopeBind(scope), key, value],
    });
  };

  const readRows = (scope: TCacheScope, issueIds?: string[]): TCachedIssue[] => {
    const rows = issueIds
      ? db.selectObjects(
          "SELECT data FROM issues WHERE workspace = ? AND project = ? AND id IN (SELECT value FROM json_each(?))",
          [...scopeBind(scope), JSON.stringify(issueIds)]
        )
      : db.selectObjects("SELECT data FROM issues WHERE workspace = ? AND project = ?", scopeBind(scope));
    return rows.map((row) => JSON.parse(String(row.data)) as TCachedIssue);
  };

  return {
    getIssues: async (scope, issueIds) => {
      assertScope(scope);
      if (issueIds && issueIds.length === 0) return [];
      return readRows(scope, issueIds);
    },

    upsertIssues: async (scope, issues) => {
      assertScope(scope);
      const incoming = issues.filter((issue) => issue?.id);
      if (incoming.length === 0) return;
      db.transaction(() => {
        const existing = new Map(
          readRows(
            scope,
            incoming.map((issue) => issue.id)
          ).map((row) => [row.id, row])
        );
        for (const issue of incoming) {
          const merged = { ...existing.get(issue.id), ...issue };
          db.exec({
            sql: "INSERT OR REPLACE INTO issues (workspace, project, id, updated_at, data) VALUES (?, ?, ?, ?, ?)",
            bind: [
              ...scopeBind(scope),
              issue.id,
              merged.updated_at ? String(merged.updated_at) : null,
              JSON.stringify(merged),
            ],
          });
        }
      });
    },

    deleteIssues: async (scope, issueIds) => {
      assertScope(scope);
      if (issueIds.length === 0) return;
      db.exec({
        sql: "DELETE FROM issues WHERE workspace = ? AND project = ? AND id IN (SELECT value FROM json_each(?))",
        bind: [...scopeBind(scope), JSON.stringify(issueIds)],
      });
    },

    getLastSyncedAt: (scope) => getSyncValue(scope, LAST_SYNCED_AT),
    setLastSyncedAt: (scope, value) => setSyncValue(scope, LAST_SYNCED_AT, value),
    getSyncValue,
    setSyncValue,

    getView: async (scope, viewKey): Promise<TCachedView | undefined> => {
      assertScope(scope);
      const [row] = db.selectObjects(
        "SELECT data, cached_at FROM views WHERE workspace = ? AND project = ? AND view_key = ?",
        [...scopeBind(scope), viewKey]
      );
      if (!row) return undefined;
      return { skeleton: JSON.parse(String(row.data)) as TViewSkeleton, cachedAt: Number(row.cached_at) };
    },

    putView: async (scope, viewKey, skeleton, cachedAt) => {
      assertScope(scope);
      db.transaction(() => {
        db.exec({
          sql: "INSERT OR REPLACE INTO views (workspace, project, view_key, data, cached_at) VALUES (?, ?, ?, ?, ?)",
          bind: [...scopeBind(scope), viewKey, JSON.stringify(skeleton), cachedAt],
        });
        db.exec({
          sql: `DELETE FROM views WHERE workspace = ? AND project = ? AND view_key NOT IN (
                  SELECT view_key FROM views WHERE workspace = ? AND project = ?
                  ORDER BY cached_at DESC LIMIT ${MAX_VIEWS_PER_PROJECT})`,
          bind: [...scopeBind(scope), ...scopeBind(scope)],
        });
      });
    },

    clearProject: async (scope) => {
      assertScope(scope);
      db.transaction(() => {
        ["issues", "sync_state", "views"].forEach((table) =>
          db.exec({ sql: `DELETE FROM ${table} WHERE workspace = ? AND project = ?`, bind: scopeBind(scope) })
        );
      });
    },

    clearWorkspacesExcept: async (workspaceSlugs) => {
      const keep = JSON.stringify(workspaceSlugs);
      db.transaction(() => {
        ["issues", "sync_state", "views"].forEach((table) =>
          db.exec({ sql: `DELETE FROM ${table} WHERE workspace NOT IN (SELECT value FROM json_each(?))`, bind: [keep] })
        );
      });
    },

    clearAll: async () => {
      db.transaction(() => {
        ["issues", "sync_state", "views", "meta"].forEach((table) => db.exec({ sql: `DELETE FROM ${table}` }));
      });
    },

    getOwner: async () => {
      const [row] = db.selectObjects("SELECT value FROM meta WHERE key = 'owner'");
      return row ? String(row.value) : undefined;
    },

    setOwner: async (userId) => {
      db.exec({ sql: "INSERT OR REPLACE INTO meta (key, value) VALUES ('owner', ?)", bind: [userId] });
    },
  };
};
