// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Export and restore of a whole Durable Object database (every table except SQLite's own and
// `_meta`, which holds the schema version). The export is gzipped JSON with row counts, so a
// restore can be checked against it.
//
// Restoring an export taken before a later migration works: rows are inserted by column name,
// columns added since take their defaults, and tables added since are left empty. A migration
// that renames or drops a column must keep old exports restorable (test/backup.test.ts has a
// restore of an export that predates a column and a table).

export const BACKUP_FORMAT = 1;

export type TBackupKind = "workspace" | "auth" | "project";
/** Which rows of a table an export keeps (a WHERE clause), or null to leave the table out. */
export type TRowFilter = (table: string, columns: string[]) => { where: string; args: SqlStorageValue[] } | null;

export type TBackupTable = { columns: string[]; rows: unknown[][] };

export type TBackup = {
  format: typeof BACKUP_FORMAT;
  kind: TBackupKind;
  /** Workspace id, or "global" for the auth database. */
  id: string;
  schemaVersion: number;
  exportedAt: string;
  /** Rows per table, for checking a restore. */
  counts: Record<string, number>;
  tables: Record<string, TBackupTable>;
};

/** Tables that are backed up: all but SQLite's and the runtime's own (`_cf_*`, `__*`) and `_meta`. */
export const backupTables = (sql: SqlStorage): string[] =>
  sql
    .exec<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table'
         AND name NOT LIKE 'sqlite!_%' ESCAPE '!' AND name NOT LIKE '!_cf!_%' ESCAPE '!'
         AND name NOT LIKE '!_!_%' ESCAPE '!' AND name <> '_meta'
       ORDER BY name`
    )
    .toArray()
    .map((row) => row.name);

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`;

const columnsOf = (sql: SqlStorage, table: string): string[] =>
  sql
    .exec<{ name: string }>(`PRAGMA table_info(${quote(table)})`)
    .toArray()
    .map((row) => row.name);

/** How many rows each table has, to compare a backup with its restore. */
export const countRows = (sql: SqlStorage): Record<string, number> =>
  Object.fromEntries(
    backupTables(sql).map((table) => [
      table,
      sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${quote(table)}`).one().n,
    ])
  );

// SQLite values are numbers, strings, null or blobs; blobs travel as base64.
const BLOB = "$b64";
const encodeValue = (value: unknown) => {
  if (!(value instanceof ArrayBuffer)) return value;
  let binary = "";
  for (const byte of new Uint8Array(value)) binary += String.fromCharCode(byte);
  return { [BLOB]: btoa(binary) };
};
const decodeValue = (value: unknown) => {
  if (value && typeof value === "object" && BLOB in value) {
    return Uint8Array.from(atob(String((value as Record<string, unknown>)[BLOB])), (c) => c.charCodeAt(0)).buffer;
  }
  return value;
};

/** Every table of a database as one backup; `filter` can leave rows out. */
export const exportDatabase = (
  sql: SqlStorage,
  meta: { kind: TBackupKind; id: string; schemaVersion: number; now?: Date },
  filter: TRowFilter = () => ({ where: "1", args: [] })
): TBackup => {
  const tables: Record<string, TBackupTable> = {};
  const counts: Record<string, number> = {};
  for (const table of backupTables(sql)) {
    const columns = columnsOf(sql, table);
    const only = filter(table, columns);
    if (!only) continue;
    const rows = [
      ...sql
        .exec(`SELECT ${columns.map(quote).join(", ")} FROM ${quote(table)} WHERE ${only.where}`, ...only.args)
        .raw(),
    ].map((row) => row.map(encodeValue));
    tables[table] = { columns, rows };
    counts[table] = rows.length;
  }
  return {
    format: BACKUP_FORMAT,
    kind: meta.kind,
    id: meta.id,
    schemaVersion: meta.schemaVersion,
    exportedAt: (meta.now ?? new Date()).toISOString(),
    counts,
    tables,
  };
};

/**
 * Replaces every backed-up table with the export's rows, in one transaction: either the whole
 * export is restored or nothing changes. Returns the row counts afterwards.
 */
export const restoreDatabase = (storage: DurableObjectStorage, backup: TBackup): Record<string, number> => {
  const sql = storage.sql;
  storage.transactionSync(() => {
    // Rows go in table by table; check references once, at the end.
    sql.exec("PRAGMA defer_foreign_keys = ON");
    const current = backupTables(sql);
    for (const table of current) sql.exec(`DELETE FROM ${quote(table)}`);
    for (const table of current) {
      const saved = backup.tables[table];
      if (!saved) continue;
      // Only columns that exist now; the names come from this database, never from the file.
      const existing = new Set(columnsOf(sql, table));
      const keep = saved.columns
        .map((column, index) => ({ column, index }))
        .filter(({ column }) => existing.has(column));
      if (keep.length === 0) continue;
      const insert = `INSERT INTO ${quote(table)} (${keep.map(({ column }) => quote(column)).join(", ")})
        VALUES (${keep.map(() => "?").join(", ")})`;
      for (const row of saved.rows) sql.exec(insert, ...keep.map(({ index }) => decodeValue(row[index])));
    }
  });
  return countRows(sql);
};

/** Tables whose row count after a restore differs from the export's. */
export const countMismatches = (expected: Record<string, number>, actual: Record<string, number>) =>
  Object.keys(expected)
    .filter((table) => (actual[table] ?? 0) !== expected[table])
    .map((table) => ({ table, expected: expected[table] ?? 0, actual: actual[table] ?? 0 }));

const pipe = async (bytes: BufferSource, transform: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());

/** A backup as compressed bytes. */
export const encodeBackup = (backup: TBackup) =>
  pipe(new TextEncoder().encode(JSON.stringify(backup)), new CompressionStream("gzip"));

/** Reads compressed bytes back, refusing anything that is not a backup in this format. */
export const decodeBackup = async (bytes: ArrayBuffer | Uint8Array): Promise<TBackup> => {
  const parsed = JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream("gzip")))) as TBackup;
  if (parsed?.format !== BACKUP_FORMAT || typeof parsed.tables !== "object")
    throw new Error("not a backup in a known format");
  return parsed;
};

/** The date in UTC, as 2026-01-31. */
export const utcDay = (date: Date) => date.toISOString().slice(0, 10);

/** Where a workspace's backup for one day is stored. */
export const workspaceBackupKey = (workspaceId: string, day: string) =>
  `backups/workspaces/${workspaceId}/${day}.json.gz`;
/** Where the accounts' backup for one day is stored. */
export const authBackupKey = (day: string) => `backups/auth/${day}.json.gz`;
/** A project export, downloadable at /api/exports/<workspace>/<token> for EXPORT_DAYS. */
export const exportKey = (workspaceId: string, token: string) => `exports/${workspaceId}/${token}.json.gz`;
export const EXPORT_DAYS = 7;

/**
 * Writes an export to R2 and returns its key, size and row counts. `reserve` is asked first, so
 * the bucket stays under the free amounts; a refusal throws.
 */
export const storeBackup = async (
  bucket: R2Bucket,
  key: string,
  backup: TBackup,
  reserve: (bytes: number) => boolean | Promise<boolean>
) => {
  const body = await encodeBackup(backup);
  if (!(await reserve(body.byteLength))) throw new Error("R2 is near its free-plan limit; backup skipped");
  await bucket.put(key, body, {
    httpMetadata: { contentType: "application/json", contentEncoding: "gzip" },
    customMetadata: { schemaVersion: String(backup.schemaVersion), rows: JSON.stringify(backup.counts) },
  });
  return { key, bytes: body.byteLength, counts: backup.counts };
};

/** A stored backup, or null when there is none. */
export const loadBackup = async (bucket: R2Bucket, key: string): Promise<TBackup | null> => {
  const object = await bucket.get(key);
  return object ? decodeBackup(await object.arrayBuffer()) : null;
};

/** `_meta` keys for small operational values (not part of exports). */
export const readMeta = (sql: SqlStorage, key: string): string | undefined =>
  sql.exec<{ value: string }>("SELECT value FROM _meta WHERE key = ?", key).toArray()[0]?.value;

/** Saves one of the database's own settings. */
export const writeMeta = (sql: SqlStorage, key: string, value: string) => {
  sql.exec(
    "INSERT INTO _meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    value
  );
};
