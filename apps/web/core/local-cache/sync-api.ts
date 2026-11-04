/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";
import type { TSyncApi } from "./sync";
import type { TCachedIssue } from "./types";

/** Error from a sync request that keeps the HTTP status (403/404 mean access was lost). */
export class IssueSyncError extends Error {
  constructor(
    message: string,
    readonly status: number | undefined
  ) {
    super(message);
  }
}

/** A stalled request must not block later syncs (focus/poll share one in-flight pass). */
const SYNC_REQUEST_TIMEOUT_MS = 30_000;

const rethrow = (error: { response?: { status?: number }; message?: string }): never => {
  throw new IssueSyncError(error?.message ?? "sync request failed", error?.response?.status);
};

/** The two existing endpoints used for delta sync (no backend changes). */
export class IssueSyncService extends APIService implements TSyncApi {
  constructor() {
    super(API_BASE_URL);
  }

  getChangedIssues: TSyncApi["getChangedIssues"] = (scope, query) =>
    this.get(`/api/workspaces/${scope.workspaceSlug}/projects/${scope.projectId}/v2/issues/`, {
      params: query,
      timeout: SYNC_REQUEST_TIMEOUT_MS,
    })
      .then(
        (response) => response?.data as { results?: TCachedIssue[]; next_cursor?: string; next_page_results?: boolean }
      )
      .catch(rethrow);

  getDeletedIssueIds: TSyncApi["getDeletedIssueIds"] = (scope, query) =>
    this.get(`/api/workspaces/${scope.workspaceSlug}/projects/${scope.projectId}/deleted-issues/`, {
      params: query,
      timeout: SYNC_REQUEST_TIMEOUT_MS,
    })
      .then((response) => (Array.isArray(response?.data) ? (response.data as string[]) : []))
      .catch(rethrow);
}
