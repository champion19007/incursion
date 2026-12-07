// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { TSqlLike } from "./apply";

/** The part of an `@sqlite.org/sqlite-wasm` oo1 database this adapter uses. */
export type TOo1Database = {
  exec(options: {
    sql: string;
    bind?: unknown[];
    rowMode: "object";
    returnValue: "resultRows";
  }): Record<string, unknown>[];
};

/**
 * Adapts a sqlite-wasm oo1 database (OPFS in the browser worker, in-memory in tests) to TSqlLike.
 * Each statement runs immediately, so writes happen even if the rows are never read.
 */
export const fromSqliteWasm = (db: TOo1Database): TSqlLike => ({
  exec(query, ...bindings) {
    const rows = db.exec({
      sql: query,
      ...(bindings.length > 0 ? { bind: bindings } : {}),
      rowMode: "object",
      returnValue: "resultRows",
    });
    return { toArray: () => rows };
  },
});
