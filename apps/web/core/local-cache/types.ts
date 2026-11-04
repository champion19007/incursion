/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TIssue, TIssuesResponse } from "@plane/types";

/** Every cached row and setting belongs to exactly one workspace + project. */
export type TCacheScope = {
  workspaceSlug: string;
  projectId: string;
};

/** A work item row as stored: any subset of TIssue fields, always with its id. */
export type TCachedIssue = Partial<TIssue> & { id: string };

/**
 * A view snapshot: the server's grouped/paginated response with every work item
 * replaced by its id. Rebuilt from the latest rows when read.
 */
export type TViewSkeleton = Omit<TIssuesResponse, "results"> & { results: unknown };

export type TCachedView = {
  skeleton: TViewSkeleton;
  /** Local clock (ms) when the snapshot was written. */
  cachedAt: number;
};

/**
 * Browser cache for project work items. Implementations must scope every read and
 * write by workspace and project. Swappable: the store only depends on this interface.
 */
export interface IIssueCache {
  getIssues(scope: TCacheScope, issueIds?: string[]): Promise<TCachedIssue[]>;
  /** Shallow-merges each row into the stored row (fields absent from the input are kept). */
  upsertIssues(scope: TCacheScope, issues: TCachedIssue[]): Promise<void>;
  deleteIssues(scope: TCacheScope, issueIds: string[]): Promise<void>;
  /** Server timestamp (ISO, UTC) of the newest row seen by the last sync. */
  getLastSyncedAt(scope: TCacheScope): Promise<string | undefined>;
  setLastSyncedAt(scope: TCacheScope, value: string): Promise<void>;

  /** Small per-project values (e.g. last full reconciliation, last change). */
  getSyncValue(scope: TCacheScope, key: string): Promise<string | undefined>;
  setSyncValue(scope: TCacheScope, key: string, value: string): Promise<void>;

  getView(scope: TCacheScope, viewKey: string): Promise<TCachedView | undefined>;
  putView(scope: TCacheScope, viewKey: string, skeleton: TViewSkeleton, cachedAt: number): Promise<void>;

  clearProject(scope: TCacheScope): Promise<void>;
  /** Removes every workspace not listed (the user lost access to it). */
  clearWorkspacesExcept(workspaceSlugs: string[]): Promise<void>;
  clearAll(): Promise<void>;

  /** Cache owner (user id). A different owner means the cache must be wiped. */
  getOwner(): Promise<string | undefined>;
  setOwner(userId: string): Promise<void>;
}
