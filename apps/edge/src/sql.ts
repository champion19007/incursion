// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Every Durable Object database records its schema version in `_meta` and upgrades itself
// with ordered migrations the first time the object starts after a deploy.

export type TMigration = {
  version: number;
  name: string;
  up: (sql: SqlStorage) => void;
};

export const SCHEMA_VERSION_KEY = "schema_version";

/** How many migrations this database has had. */
export const readSchemaVersion = (sql: SqlStorage): number => {
  sql.exec("CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT");
  const row = sql.exec<{ value: string }>("SELECT value FROM _meta WHERE key = ?", SCHEMA_VERSION_KEY).toArray()[0];
  return row ? Number(row.value) : 0;
};

/** Applies pending migrations, each in its own transaction. Returns the resulting version. */
export const migrate = (storage: DurableObjectStorage, migrations: readonly TMigration[]): number => {
  const sql = storage.sql;
  const latest = migrations.reduce((max, migration) => Math.max(max, migration.version), 0);
  const current = readSchemaVersion(sql);
  if (current > latest) {
    // Code was rolled back below the database version. Refuse to run rather than misread data.
    throw new Error(`database schema ${current} is newer than this code (${latest})`);
  }
  const pending = [...migrations].filter((migration) => migration.version > current);
  pending.sort((a, b) => a.version - b.version);
  for (const migration of pending) {
    storage.transactionSync(() => {
      migration.up(sql);
      sql.exec(
        "INSERT INTO _meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        SCHEMA_VERSION_KEY,
        String(migration.version)
      );
    });
  }
  return Math.max(current, latest);
};

/** Result type for Durable Object RPC methods (class identity of thrown errors does not cross RPC). */
export type TResult<T> = { ok: true; value: T } | { ok: false; status: number; code: string; field?: string };

/** A successful result. */
export const ok = <T>(value: T): TResult<T> => ({ ok: true, value });
/** A refusal: the HTTP status and a code the screens can explain. */
export const fail = (status: number, code: string): { ok: false; status: number; code: string } => ({
  ok: false,
  status,
  code,
});
