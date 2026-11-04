/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IIssueCache } from "./types";

type TPending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const CALL_TIMEOUT_MS = 10_000;
const INIT_TIMEOUT_MS = 5_000;

const METHODS: (keyof IIssueCache)[] = [
  "getIssues",
  "upsertIssues",
  "deleteIssues",
  "getLastSyncedAt",
  "setLastSyncedAt",
  "getSyncValue",
  "setSyncValue",
  "getView",
  "putView",
  "clearProject",
  "clearWorkspacesExcept",
  "clearAll",
  "getOwner",
  "setOwner",
];

/**
 * Starts the SQLite worker and returns an IIssueCache that forwards calls to it, or null
 * when the worker or OPFS cannot be used (private windows, unsupported browsers, or another
 * tab already holding the database). Callers then use the API directly.
 */
export const createWorkerIssueCache = async (): Promise<{ cache: IIssueCache; terminate: () => void } | null> => {
  let worker: Worker;
  try {
    worker = new Worker(new URL("./sqlite.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }

  let nextId = 0;
  const pending = new Map<number, TPending>();
  worker.addEventListener("message", (event: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const call = pending.get(event.data.id);
    if (!call) return;
    pending.delete(event.data.id);
    clearTimeout(call.timer);
    if (event.data.error !== undefined) call.reject(new Error(event.data.error));
    else call.resolve(event.data.result);
  });
  worker.addEventListener("error", () => {
    pending.forEach((call) => {
      clearTimeout(call.timer);
      call.reject(new Error("issue cache worker failed"));
    });
    pending.clear();
  });

  const call = (method: string, args: unknown[], timeoutMs = CALL_TIMEOUT_MS) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`issue cache: ${method} timed out`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      worker.postMessage({ id, method, args }, []);
    });

  try {
    await call("init", [], INIT_TIMEOUT_MS);
  } catch {
    worker.terminate();
    return null;
  }

  const cache = Object.fromEntries(
    METHODS.map((method) => [method, (...args: unknown[]) => call(method, args)])
  ) as unknown as IIssueCache;
  return { cache, terminate: () => worker.terminate() };
};
