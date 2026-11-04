/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IIssueCache, TCacheScope, TCachedIssue } from "./types";

export const SYNC_KEYS = {
  /** Local clock (ms) of the last complete reconciliation against the full row list. */
  lastFullSync: "last_full_sync_at",
  /** Local clock (ms) of the last time any cached row changed (sync or local write). */
  changedAt: "changed_at",
} as const;

/** API calls used by the sync (implemented with IssueService in the app, faked in tests). */
export type TSyncApi = {
  /** GET .../v2/issues/ — rows ordered by updated_at, paginated with cursor/per_page. */
  getChangedIssues(
    scope: TCacheScope,
    query: { updated_at__gt?: string; cursor?: string; per_page: number }
  ): Promise<{ results?: TCachedIssue[]; next_cursor?: string; next_page_results?: boolean }>;
  /** GET .../deleted-issues/ — ids of deleted or archived work items. */
  getDeletedIssueIds(scope: TCacheScope, query: { updated_at__gt?: string }): Promise<string[]>;
};

export type TSyncOptions = {
  now?: number;
  /** Fetch every deleted/archived id instead of only recent ones (used when a project is opened). */
  includeAllDeleted?: boolean;
  /** Re-read every row after this long, to catch changes that do not bump updated_at. */
  reconcileAfterMs?: number;
  /** Re-read this much before the watermark, so rows committed out of order are not missed. */
  overlapMs?: number;
  perPage?: number;
  maxPages?: number;
  /** Return false to drop the result without writing (sign-out or project switch happened). */
  isCurrent?: () => boolean;
};

export type TSyncResult = {
  /** New or changed rows (compared with the cache). */
  changed: TCachedIssue[];
  /** Ids removed from the cache: deleted, archived or no longer visible. */
  removedIds: string[];
  full: boolean;
  hasChanges: boolean;
};

export const DEFAULT_RECONCILE_AFTER_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_OVERLAP_MS = 2 * 60 * 1000;
const EPOCH = "1970-01-01T00:00:00.000Z";

const time = (value: unknown): number => {
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
};

/**
 * One sync pass for a project: fetch rows changed since the last watermark (or every row
 * when a reconciliation is due), fetch deleted/archived ids, and apply both to the cache.
 */
export const syncProjectIssues = async (
  cache: IIssueCache,
  api: TSyncApi,
  scope: TCacheScope,
  options: TSyncOptions = {}
): Promise<TSyncResult> => {
  const now = options.now ?? Date.now();
  const reconcileAfterMs = options.reconcileAfterMs ?? DEFAULT_RECONCILE_AFTER_MS;
  const overlapMs = options.overlapMs ?? DEFAULT_OVERLAP_MS;
  const perPage = options.perPage ?? 1000;
  const maxPages = options.maxPages ?? 100;
  const empty: TSyncResult = { changed: [], removedIds: [], full: false, hasChanges: false };

  const [lastSyncedAt, lastFullSync] = await Promise.all([
    cache.getLastSyncedAt(scope),
    cache.getSyncValue(scope, SYNC_KEYS.lastFullSync),
  ]);
  const full = !lastSyncedAt || !lastFullSync || now - Number(lastFullSync) > reconcileAfterMs;
  const since = full ? undefined : new Date(time(lastSyncedAt) - overlapMs).toISOString();

  const readChangedRows = async () => {
    const rows: TCachedIssue[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      // Pages must be read in order: each response carries the cursor for the next one.
      // oxlint-disable-next-line no-await-in-loop
      const page = await api.getChangedIssues(scope, {
        ...(since ? { updated_at__gt: since } : {}),
        ...(cursor ? { cursor } : {}),
        per_page: perPage,
      });
      rows.push(...(page.results ?? []));
      cursor = page.next_page_results && page.next_cursor ? page.next_cursor : undefined;
      pages += 1;
    } while (cursor && pages < maxPages);
    return { rows, complete: !cursor };
  };

  // Both requests depend only on the watermark, so they run in parallel.
  const [{ rows, complete }, deletedIds] = await Promise.all([
    readChangedRows(),
    api.getDeletedIssueIds(scope, full || options.includeAllDeleted || !since ? {} : { updated_at__gt: since }),
  ]);
  if (options.isCurrent && !options.isCurrent()) return empty;

  const deleted = new Set(deletedIds);
  const live = rows.filter((row) => row?.id && !deleted.has(row.id));
  const existing = full
    ? await cache.getIssues(scope)
    : await cache.getIssues(scope, [...live.map((row) => row.id), ...deletedIds]);
  const existingById = new Map(existing.map((row) => [row.id, row]));

  const changed = live.filter((row) => {
    const previous = existingById.get(row.id);
    return !previous || time(previous.updated_at) !== time(row.updated_at);
  });

  const removed = new Set(deletedIds.filter((id) => existingById.has(id)));
  if (full && complete) {
    // Reconciliation: anything cached that the server no longer lists is gone for this user.
    const liveIds = new Set(live.map((row) => row.id));
    existing.forEach((row) => {
      if (!liveIds.has(row.id)) removed.add(row.id);
    });
  }

  const newest = rows.reduce((max, row) => Math.max(max, time(row.updated_at)), time(lastSyncedAt));
  const watermark = newest > 0 ? new Date(newest).toISOString() : (lastSyncedAt ?? EPOCH);
  const hasChanges = changed.length > 0 || removed.size > 0;

  if (options.isCurrent && !options.isCurrent()) return empty;
  await cache.upsertIssues(scope, changed);
  await cache.deleteIssues(scope, [...removed]);
  await cache.setLastSyncedAt(scope, watermark);
  if (full && complete) await cache.setSyncValue(scope, SYNC_KEYS.lastFullSync, String(now));
  if (hasChanges) await cache.setSyncValue(scope, SYNC_KEYS.changedAt, String(now));

  return { changed, removedIds: [...removed], full, hasChanges };
};

/** Records a local write so cached view snapshots older than it are refreshed from the server. */
export const markProjectChanged = (cache: IIssueCache, scope: TCacheScope, now = Date.now()) =>
  cache.setSyncValue(scope, SYNC_KEYS.changedAt, String(now));

/** A snapshot is stale when any row changed after it was written. */
export const isViewStale = async (cache: IIssueCache, scope: TCacheScope, cachedAt: number) =>
  Number((await cache.getSyncValue(scope, SYNC_KEYS.changedAt)) ?? 0) > cachedAt;
