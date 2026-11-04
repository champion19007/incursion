/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { isEdgeBackend } from "@/edge/config";
import type { IIssueCache } from "./types";
import { createWorkerIssueCache } from "./worker-client";

export type { IIssueCache, TCacheScope, TCachedIssue } from "./types";

/** Set this localStorage key to "1" to turn the cache off in one browser (support/debugging). */
export const ISSUE_CACHE_DISABLE_KEY = "qwertyqas:disable-issue-cache";

type TOpenCache = { cache: IIssueCache; terminate: () => void } | null;

let opening: Promise<TOpenCache> | undefined;
/** Bumped on sign-out; sessions from an older generation must not write any more. */
let generation = 0;
let ownerReady: Promise<IIssueCache | null> | undefined;
let ownerId: string | undefined;

const isDisabled = () => {
  try {
    return window.localStorage.getItem(ISSUE_CACHE_DISABLE_KEY) === "1";
  } catch {
    return false;
  }
};

/** OPFS and module workers are required; private windows and old browsers lack them. */
export const isIssueCacheSupported = (): boolean =>
  // The edge backend keeps its own synced copy (core/edge); this cache is for the Django API.
  !isEdgeBackend &&
  typeof window !== "undefined" &&
  typeof Worker !== "undefined" &&
  typeof navigator !== "undefined" &&
  typeof navigator.storage?.getDirectory === "function" &&
  !isDisabled();

const openOnce = (): Promise<TOpenCache> => {
  if (!opening) opening = isIssueCacheSupported() ? createWorkerIssueCache().catch(() => null) : Promise.resolve(null);
  return opening;
};

/**
 * The cache for the signed-in user, or null (use the API). If the stored data belongs to
 * a different user, it is wiped before use so nothing leaks between accounts.
 */
export const getIssueCache = (userId: string | undefined): Promise<IIssueCache | null> => {
  if (!userId) return Promise.resolve(null);
  if (ownerReady && ownerId === userId) return ownerReady;
  ownerId = userId;
  ownerReady = openOnce().then(async (opened) => {
    if (!opened) return null;
    try {
      const owner = await opened.cache.getOwner();
      if (owner !== userId) {
        await opened.cache.clearAll();
        await opened.cache.setOwner(userId);
      }
      return opened.cache;
    } catch {
      return null;
    }
  });
  return ownerReady;
};

export const currentIssueCacheGeneration = () => generation;

/** Sign-out: delete every cached row, view and sync state for all workspaces. */
export const clearIssueCache = async (): Promise<void> => {
  generation += 1;
  ownerId = undefined;
  ownerReady = undefined;
  // Open the cache if this page has not used it yet: data from earlier page loads must go too.
  const opened = await openOnce();
  await opened?.cache.clearAll().catch(() => undefined);
};

/** Drops cached data for workspaces that are no longer in the user's workspace list. */
export const purgeIssueCacheWorkspaces = async (userId: string | undefined, workspaceSlugs: string[]) => {
  const cache = await getIssueCache(userId);
  await cache?.clearWorkspacesExcept(workspaceSlugs).catch(() => undefined);
};
