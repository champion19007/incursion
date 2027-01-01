/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TSyncStatus } from "@incursion/edge-sync";
import { recoverFromStaleAsset } from "@/lib/stale-asset-error";
import type { ILocalCopy, TLocalEvent, TOutcome } from "./local-copy";

type TPending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type TMessage = {
  id?: number;
  result?: unknown;
  error?: string;
  event?: TLocalEvent;
  slug?: string;
  outdated?: boolean;
};

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, TPending>();
const listeners = new Map<string, Set<(event: TLocalEvent) => void>>();

/**
 * The browser lost the stored copy under an open page (seen after a long sleep): the file cannot be
 * read any more, or reads as empty. Opening it again fills it from the server.
 */
const isBrokenCopy = (message: string) => /no such table|SQLITE_(IOERR|CORRUPT|NOTADB)/.test(message);

const getWorker = () => {
  if (worker) return worker;
  worker = new Worker(new URL("./sync.worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", (message: MessageEvent<TMessage>) => {
    const { id, result, error, event, slug, outdated } = message.data;
    // A newer version was deployed: reload once (guarded against loops) to get it.
    if (outdated) {
      recoverFromStaleAsset();
      return;
    }
    if (error && isBrokenCopy(error)) recoverFromStaleAsset();
    if (event && slug) {
      for (const listener of listeners.get(slug) ?? []) listener(event);
      return;
    }
    const entry = id === undefined ? undefined : pending.get(id);
    if (!entry || id === undefined) return;
    pending.delete(id);
    if (error !== undefined) entry.reject(new Error(error));
    else entry.resolve(result);
  });
  worker.addEventListener("error", (event) => {
    if (isBrokenCopy(event.message)) recoverFromStaleAsset();
    for (const entry of pending.values()) entry.reject(new Error("edge sync worker failed"));
    pending.clear();
  });
  return worker;
};

/** Starts the worker, which loads its database engine, ahead of the first call. */
export const startWorker = () => void getWorker();

const call = <T>(slug: string, method: string, args: unknown[] = []) =>
  new Promise<T>((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    getWorker().postMessage({ id, slug, method, args }, []);
  });

let current: { slug: string; userId: string; copy: ILocalCopy } | undefined;

/** The synced copy of a workspace, run in the sync worker. Opening another one closes it. */
export const workerCopy = (slug: string, userId: string): ILocalCopy => {
  if (current?.slug === slug && current.userId === userId) return current.copy;
  const opened = call<void>(slug, "open", [userId]);
  const after = <T>(method: string, args: unknown[] = []) => opened.then(() => call<T>(slug, method, args));
  const copy: ILocalCopy = {
    ready: () => after("ready"),
    query: (sql, bindings = []) => after("query", [sql, bindings]),
    mutate: (entity, type, entityId, fields = {}) => after("mutate", [entity, type, entityId, fields]),
    mutateAll: (edits) => after("mutateAll", [edits]),
    outcome: (opId, timeoutMs) => after<TOutcome>("outcome", [opId, timeoutMs]),
    status: () => after<TSyncStatus>("status"),
    search: (text, options = {}) => after("search", [text, options]),
    subscribe: (listener) => {
      const set = listeners.get(slug) ?? new Set();
      set.add(listener);
      listeners.set(slug, set);
      return () => {
        set.delete(listener);
      };
    },
    close: () => {
      listeners.delete(slug);
    },
  };
  current?.copy.close();
  current = { slug, userId, copy };
  return copy;
};

/** Deletes every workspace copy stored in this browser (sign-out). */
export const wipeWorkerCopies = () => call<void>("", "wipe");

/** Sign-out: stop syncing. The worker (and its socket) is discarded. */
export const closeWorkerCopy = () => {
  current?.copy.close();
  current = undefined;
  worker?.terminate();
  worker = undefined;
  for (const entry of pending.values()) entry.reject(new Error("signed out"));
  pending.clear();
};
