/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/// <reference lib="webworker" />
// SQLite (WASM) in a dedicated worker, persisted in the Origin Private File System through
// the "opfs-sahpool" VFS. That VFS needs no cross-origin isolation headers, but only one
// connection (one tab) can hold the pool at a time; other tabs fall back to the API.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { createSqliteIssueCache, type ISqlDatabase } from "./sqlite-store";
import type { IIssueCache } from "./types";

type TRequest = { id: number; method: keyof IIssueCache | "init"; args: unknown[] };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let cache: IIssueCache | undefined;

const init = async () => {
  if (cache) return;
  const sqlite3 = await sqlite3InitModule();
  const pool = await sqlite3.installOpfsSAHPoolVfs({
    name: "qwertyqas-issue-cache",
    // Keep the stored data if another tab currently holds the pool.
    preserveOnInitFailure: true,
  });
  const db = new pool.OpfsSAHPoolDb("/issues.sqlite3");
  // opfs-sahpool does not support WAL; keep the default rollback journal.
  db.exec({ sql: "PRAGMA synchronous = NORMAL;" });
  // oo1.DB satisfies ISqlDatabase at runtime; its overloaded exec/bind types are wider.
  cache = createSqliteIssueCache(db as unknown as ISqlDatabase);
};

scope.addEventListener("message", (event: MessageEvent<TRequest>) => {
  const { id, method, args } = event.data;
  void (async () => {
    try {
      if (method === "init") {
        await init();
        scope.postMessage({ id, result: true }, []);
        return;
      }
      if (!cache) throw new Error("issue cache: not initialised");
      const fn = cache[method] as (...params: unknown[]) => Promise<unknown>;
      scope.postMessage({ id, result: await fn(...args) }, []);
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }, []);
    }
  })();
});
