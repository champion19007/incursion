// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// How far an import has got. The page itself sends the work items (agile-pack-routes.ts), so an
// import stops when its tab is closed or reloaded. While one runs the browser asks before leaving;
// one that did stop leaves a note here, so the Imports page can say how to finish it.

import { observable, runInAction } from "mobx";

export type TImportNote = { from: string; done: number; total: number };

export const importProgress = observable<{ running: (TImportNote & { projectId: string }) | null }>({ running: null });

const keyOf = (projectId: string) => `import:${projectId}`;
const storage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};
const askBeforeLeaving = (event: Event) => event.preventDefault();

/**
 * Runs an import and follows it. `work` calls `report` with how many work items are in so far.
 * The lock tells other tabs that it is still running.
 */
export const followImport = async (
  projectId: string,
  from: string,
  total: number,
  work: (report: (done: number) => void) => Promise<void>
) => {
  const report = (done: number) => {
    const note = { from, done, total };
    runInAction(() => (importProgress.running = { ...note, projectId }));
    storage()?.setItem(keyOf(projectId), JSON.stringify(note));
  };
  const run = async () => {
    globalThis.addEventListener?.("beforeunload", askBeforeLeaving);
    try {
      report(0);
      await work(report);
      forgetImport(projectId);
    } finally {
      globalThis.removeEventListener?.("beforeunload", askBeforeLeaving);
      runInAction(() => (importProgress.running = null));
    }
  };
  const locks = globalThis.navigator?.locks;
  await (locks ? locks.request(keyOf(projectId), run) : run());
};

export const forgetImport = (projectId: string) => storage()?.removeItem(keyOf(projectId));

/** The note of an import into this project that stopped before its end, if there is one. */
export const stoppedImport = async (projectId: string): Promise<TImportNote | null> => {
  const saved = storage()?.getItem(keyOf(projectId));
  if (!saved) return null;
  const locks = await globalThis.navigator?.locks?.query();
  if (locks?.held?.some((lock) => lock.name === keyOf(projectId))) return null;
  return JSON.parse(saved) as TImportNote;
};
