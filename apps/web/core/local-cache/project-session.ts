/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TIssuesResponse } from "@plane/types";
import { createSyncScheduler, type TSyncScheduler } from "./scheduler";
import { isViewStale, markProjectChanged, syncProjectIssues, type TSyncApi, type TSyncResult } from "./sync";
import type { IIssueCache, TCacheScope, TCachedIssue } from "./types";
import { buildViewKey, fromViewSkeleton, skeletonIssueIds, toViewSkeleton } from "./view-snapshot";

export type TCachedViewRead = { response: TIssuesResponse; stale: boolean };
export type TSessionSyncResult = TSyncResult & { accessLost: boolean };

/**
 * Everything the project work-item store needs from the cache for one workspace + project.
 * All writes are dropped once the session is no longer current (sign-out, project switch).
 */
export class ProjectIssueCacheSession {
  private scheduler: TSyncScheduler | undefined;
  private syncing: Promise<TSessionSyncResult | undefined> | undefined;

  constructor(
    private readonly cache: IIssueCache,
    private readonly api: TSyncApi,
    readonly scope: TCacheScope,
    readonly isCurrent: () => boolean
  ) {}

  matches = (workspaceSlug: string, projectId: string) =>
    this.scope.workspaceSlug === workspaceSlug && this.scope.projectId === projectId;

  /** The cached snapshot of this view rebuilt from the newest rows, if one exists. */
  async readView(params: Record<string, unknown> | undefined): Promise<TCachedViewRead | undefined> {
    const view = await this.cache.getView(this.scope, buildViewKey(params));
    if (!view) return undefined;
    const rows = await this.cache.getIssues(this.scope, skeletonIssueIds(view.skeleton));
    const { response } = fromViewSkeleton(view.skeleton, new Map(rows.map((row) => [row.id, row])));
    return { response, stale: await isViewStale(this.cache, this.scope, view.cachedAt) };
  }

  /** Stores a server response for this view (rows plus an id-only skeleton). */
  async writeView(params: Record<string, unknown> | undefined, response: TIssuesResponse): Promise<void> {
    if (!this.isCurrent()) return;
    const { skeleton, issues } = toViewSkeleton(response);
    await this.cache.upsertIssues(this.scope, issues);
    await this.cache.putView(this.scope, buildViewKey(params), skeleton, Date.now());
  }

  /** One delta sync; concurrent callers share the same pass. 403/404 wipe this project's cache. */
  sync(options: { includeAllDeleted?: boolean } = {}): Promise<TSessionSyncResult | undefined> {
    this.syncing ??= syncProjectIssues(this.cache, this.api, this.scope, { ...options, isCurrent: this.isCurrent })
      .then((result) => ({ ...result, accessLost: false }))
      .catch(async (error: { status?: number }) => {
        if (error?.status === 403 || error?.status === 404) {
          await this.cache.clearProject(this.scope).catch(() => undefined);
          return { changed: [], removedIds: [], full: false, hasChanges: true, accessLost: true };
        }
        return undefined;
      })
      .finally(() => {
        this.syncing = undefined;
      });
    return this.syncing;
  }

  /** Write-through after a successful API write. Snapshots become stale until refetched. */
  async recordWrite(upserted: TCachedIssue[], removedIds: string[] = []): Promise<void> {
    if (!this.isCurrent()) return;
    await this.cache.upsertIssues(
      this.scope,
      upserted.filter((issue) => issue?.id)
    );
    await this.cache.deleteIssues(this.scope, removedIds);
    await markProjectChanged(this.cache, this.scope);
  }

  startPolling(run: () => Promise<unknown>) {
    this.stopPolling();
    this.scheduler = createSyncScheduler({ run });
    this.scheduler.start();
  }

  stopPolling() {
    this.scheduler?.stop();
    this.scheduler = undefined;
  }
}
