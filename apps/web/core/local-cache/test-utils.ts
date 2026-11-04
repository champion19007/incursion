/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Test helpers: the real SQLite schema and queries on an in-memory database (Node build of
// sqlite-wasm), so tests exercise the same SQL as the OPFS-backed worker.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { createSqliteIssueCache, type ISqlDatabase } from "./sqlite-store";
import type { IIssueCache } from "./types";

let sqlite3: Awaited<ReturnType<typeof sqlite3InitModule>> | undefined;

export const openMemoryDatabase = async (): Promise<ISqlDatabase> => {
  sqlite3 ??= await sqlite3InitModule();
  return new sqlite3.oo1.DB(":memory:") as unknown as ISqlDatabase;
};

export const createMemoryIssueCache = async (): Promise<IIssueCache> =>
  createSqliteIssueCache(await openMemoryDatabase());
