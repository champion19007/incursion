// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/**
 * Which tutorials a person has finished or skipped, kept in this browser per person. "Skip all"
 * stops every tour from starting on its own; the ? buttons and Help › Restart tutorials still work.
 */
export type TTutorialProgress = { skipAll: boolean; done: string[] };

const EMPTY: TTutorialProgress = { skipAll: false, done: [] };
const key = (userId: string) => `qq-tutorials:v1:${userId}`;

export const readProgress = (userId: string, storage: Pick<Storage, "getItem"> = localStorage): TTutorialProgress => {
  try {
    const saved = JSON.parse(storage.getItem(key(userId)) ?? "null") as Partial<TTutorialProgress> | null;
    return { skipAll: saved?.skipAll === true, done: Array.isArray(saved?.done) ? saved.done : [] };
  } catch {
    return { ...EMPTY };
  }
};

const write = (userId: string, progress: TTutorialProgress, storage: Pick<Storage, "setItem">) => {
  try {
    storage.setItem(key(userId), JSON.stringify(progress));
  } catch {
    // Private windows can refuse storage; the tour then simply shows again next time.
  }
};

export const markTourDone = (userId: string, tourId: string, storage: Storage = localStorage) => {
  const progress = readProgress(userId, storage);
  if (!progress.done.includes(tourId)) write(userId, { ...progress, done: [...progress.done, tourId] }, storage);
};

export const skipAllTours = (userId: string, storage: Storage = localStorage) =>
  write(userId, { ...readProgress(userId, storage), skipAll: true }, storage);

export const restartTours = (userId: string, storage: Storage = localStorage) => write(userId, { ...EMPTY }, storage);

/** A tour starts by itself only the first time, and never after "Skip all tutorials". */
export const shouldAutoStart = (progress: TTutorialProgress, tourId: string) =>
  !progress.skipAll && !progress.done.includes(tourId);
