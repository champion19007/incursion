/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/// <reference lib="webworker" />
// The workspace's synced copy (edge backend): SQLite (WASM) persisted in the Origin Private
// File System through the "opfs-sahpool" VFS, kept in sync by @incursion/edge-sync's SyncClient
// over the workspace WebSocket. Only one tab can hold the OPFS pool; other tabs keep their
// copy in memory and load it from a snapshot.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { fromSqliteWasm, SyncClient, type TOo1Database, type TSnapshot, type TSqlLike } from "@incursion/edge-sync";
import { LocalCopy } from "./local-copy";

type TRequest = { id: number; slug: string; method: string; args: unknown[] };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const clientId = `tab-${crypto.randomUUID()}`;
type TSqlite = Awaited<ReturnType<typeof sqlite3InitModule>>;
type TPool = Awaited<ReturnType<TSqlite["installOpfsSAHPoolVfs"]>>;
type TEngine = { sqlite3: TSqlite; pool: TPool | null };
let engine: Promise<TEngine> | undefined;
let active: { slug: string; copy: LocalCopy } | undefined;

const loadEngine = async (): Promise<TEngine> => {
  const sqlite3 = await sqlite3InitModule();
  // Refused when another tab holds the pool, or OPFS is unavailable (private window): memory only.
  const pool = await sqlite3
    .installOpfsSAHPoolVfs({ name: "qwertyqas-edge", preserveOnInitFailure: true })
    .catch(() => null);
  return { sqlite3, pool };
};

/** One load shared by every caller; a failed one is tried again by the next. */
const ensurePool = () => {
  engine ??= loadEngine().catch((error: unknown) => {
    engine = undefined;
    throw error;
  });
  return engine;
};

// Start at once: the page creates this worker before it knows which workspace to open.
ensurePool().catch(() => undefined);

type TMoveToMemory = (error: unknown) => TSqlLike | undefined;

/** The disk is full or blocked: carry on with the same data in memory, so edits still reach the server. */
const memoryCopy = (lib: TSqlite, db: InstanceType<TPool["OpfsSAHPoolDb"]>): TMoveToMemory => {
  const { SQLITE_IOERR, SQLITE_FULL, SQLITE_CANTOPEN, SQLITE_READONLY } = lib.capi;
  let moved = false;
  return (error) => {
    const code = error instanceof lib.SQLite3Error ? (error.resultCode ?? 0) & 0xff : 0;
    if (moved || !new Set<number>([SQLITE_IOERR, SQLITE_FULL, SQLITE_CANTOPEN, SQLITE_READONLY]).has(code))
      return undefined;
    const bytes = lib.capi.sqlite3_js_db_export(db);
    const memory = new lib.oo1.DB(":memory:");
    const data = lib.wasm.allocFromTypedArray(bytes);
    memory.checkRc(
      lib.capi.sqlite3_deserialize(
        memory,
        "main",
        data,
        bytes.byteLength,
        bytes.byteLength,
        lib.capi.SQLITE_DESERIALIZE_FREEONCLOSE | lib.capi.SQLITE_DESERIALIZE_RESIZEABLE
      )
    );
    moved = true;
    console.warn("edge copy: cannot write to this browser's storage, continuing in memory", error);
    return fromSqliteWasm(memory as unknown as TOo1Database);
  };
};

/** Connects to the stored copy, or to one in memory when the browser cannot store it. */
const openClient = async (
  file: string,
  connect: (db: TOo1Database, onWriteFailed?: TMoveToMemory) => SyncClient
): Promise<SyncClient> => {
  const { sqlite3: lib, pool: opfs } = await ensurePool();
  if (opfs) {
    let db: InstanceType<TPool["OpfsSAHPoolDb"]> | undefined;
    try {
      // The pool starts with six files and never grows by itself. Keep one free for this database
      // and one for its journal, which every write needs.
      await opfs.reserveMinimumCapacity(Number(opfs.getFileCount()) + 2);
      db = new opfs.OpfsSAHPoolDb(file);
      // Only a new file takes it. Each page is one write to the disk, and the first copy of a workspace
      // with thousands of work items spent most of its time on them.
      db.exec("PRAGMA page_size = 32768");
      return connect(db as unknown as TOo1Database, memoryCopy(lib, db));
    } catch (error) {
      db?.close();
      console.warn("edge copy: cannot store this workspace, keeping it in memory", error);
    }
  }
  return connect(new lib.oo1.DB(":memory:") as unknown as TOo1Database);
};

const fileFor = (userId: string, slug: string) => `/edge-${userId}-${slug}.sqlite3`.replace(/[^A-Za-z0-9/._-]/g, "_");

let opening: Promise<void> = Promise.resolve();

/** Opens are serialised so a quick workspace switch cannot interleave two of them. */
const open = (slug: string, userId: string) => {
  opening = opening.catch(() => undefined).then(() => openNow(slug, userId));
  return opening;
};

const openNow = async (slug: string, userId: string) => {
  if (active?.slug === slug) return;
  active?.copy.close();
  active = undefined;
  const copy = new LocalCopy();
  const wsUrl = `${scope.location.origin.replace(/^http/, "ws")}/api/workspaces/${encodeURIComponent(slug)}/ws`;
  const connect = (db: TOo1Database, onWriteFailed?: TMoveToMemory) =>
    new SyncClient({
      sql: fromSqliteWasm(db),
      userId,
      clientId,
      onWriteFailed,
      openSocket: () => new WebSocket(wsUrl),
      fetchSnapshot: async () => {
        const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/snapshot`, {
          credentials: "same-origin",
        });
        if (!response.ok) throw new Error(`snapshot: ${response.status}`);
        return (await response.json()) as TSnapshot;
      },
      onChange: (entities) => copy.handle({ type: "change", entities: [...entities] }),
      onReject: (rejection) => copy.handle({ type: "reject", rejection }),
      onStatus: (status) => copy.handle({ type: "status", status }),
      // The page reloads (worker-copy.ts); a worker cannot.
      onOutdated: () => scope.postMessage({ outdated: true }, []),
    });
  const client = await openClient(fileFor(userId, slug), connect);
  copy.attach(client);
  // A worker's postMessage takes a transfer list, not a target origin.
  copy.subscribe((event) => scope.postMessage({ event, slug }, []));
  active = { slug, copy };
  client.start();
};

/** Sign-out: close the open copy and delete every stored one. */
const wipe = async () => {
  await opening.catch(() => undefined);
  active?.copy.close();
  active = undefined;
  const { pool: opfs } = await ensurePool();
  await opfs?.wipeFiles();
};

const call = (slug: string, method: string, args: unknown[]): Promise<unknown> => {
  if (method === "open") return open(slug, args[0] as string);
  if (method === "wipe") return wipe();
  // A call for a workspace the UI has since left: refuse rather than answer from another one.
  if (active?.slug !== slug) throw new Error("edge copy: workspace not open");
  const copy = active.copy;
  switch (method) {
    case "ready":
      return copy.ready();
    case "query":
      return copy.query(args[0] as string, args[1] as unknown[]);
    case "mutate":
      return copy.mutate(...(args as Parameters<LocalCopy["mutate"]>));
    case "mutateAll":
      return copy.mutateAll(...(args as Parameters<LocalCopy["mutateAll"]>));
    case "outcome":
      return copy.outcome(args[0] as string, args[1] as number);
    case "status":
      return copy.status();
    case "search":
      return copy.search(args[0] as string, args[1] as Parameters<LocalCopy["search"]>[1]);
    default:
      throw new Error(`edge copy: unknown method ${method}`);
  }
};

scope.addEventListener("message", (event: MessageEvent<TRequest>) => {
  const { id, slug, method, args } = event.data;
  void (async () => {
    try {
      scope.postMessage({ id, result: await call(slug, method, args) }, []);
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }, []);
    }
  })();
});
