/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { clearIssueCache, currentIssueCacheGeneration, getIssueCache } from "./index";
import { ProjectIssueCacheSession } from "./project-session";
import { IssueSyncService } from "./sync-api";
import type { TCachedIssue } from "./types";

const sessions = new Map<string, ProjectIssueCacheSession>();
let api: IssueSyncService | undefined;

/** The cache session for a project, or null when the cache is unavailable (use the API). */
export const openProjectCacheSession = async (
  userId: string | undefined,
  workspaceSlug: string,
  projectId: string
): Promise<ProjectIssueCacheSession | null> => {
  if (!workspaceSlug || !projectId) return null;
  const cache = await getIssueCache(userId).catch(() => null);
  if (!cache) return null;
  const key = `${workspaceSlug}/${projectId}`;
  const existing = sessions.get(key);
  if (existing?.isCurrent()) return existing;
  const generation = currentIssueCacheGeneration();
  const session = new ProjectIssueCacheSession(
    cache,
    (api ??= new IssueSyncService()),
    { workspaceSlug, projectId },
    () => currentIssueCacheGeneration() === generation
  );
  sessions.set(key, session);
  return session;
};

/** Fire-and-forget write-through after a successful API write; never throws. */
export const recordIssueCacheWrite = (
  userId: string | undefined,
  workspaceSlug: string,
  projectId: string,
  upserted: TCachedIssue[],
  removedIds: string[] = []
) => {
  if (!userId || !workspaceSlug || !projectId) return;
  void openProjectCacheSession(userId, workspaceSlug, projectId)
    .then((session) => session?.recordWrite(upserted, removedIds))
    .catch(() => undefined);
};

/** Sign-out: stop every poller and delete all cached data. */
export const signOutIssueCache = async () => {
  sessions.forEach((session) => session.stopPolling());
  sessions.clear();
  await clearIssueCache();
};

/**
 * Clears the cache before the page navigates away. Sign-out submits a form (full page
 * navigation), so a clear started afterwards would be cut off. Capped so a stuck worker
 * never blocks signing out.
 */
export const clearIssueCacheBeforeSignOut = (timeoutMs = 3_000) =>
  Promise.race([
    signOutIssueCache().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
