/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { action, makeObservable, runInAction } from "mobx";
// types
import type {
  TIssue,
  TLoader,
  ViewFlags,
  IssuePaginationOptions,
  TIssuesResponse,
  TBulkOperationsPayload,
} from "@plane/types";
// helpers
// base class
import type { ProjectIssueCacheSession } from "@/local-cache/project-session";
import { openProjectCacheSession } from "@/local-cache/registry";
import type { IBaseIssuesStore } from "../helpers/base-issues.store";
import { BaseIssuesStore } from "../helpers/base-issues.store";
// services
import type { IIssueRootStore } from "../root.store";
import type { IProjectIssuesFilter } from "./filter.store";

export interface IProjectIssues extends IBaseIssuesStore {
  viewFlags: ViewFlags;
  // action
  fetchIssues: (
    workspaceSlug: string,
    projectId: string,
    loadType: TLoader,
    option: IssuePaginationOptions
  ) => Promise<TIssuesResponse | undefined>;
  fetchIssuesWithExistingPagination: (
    workspaceSlug: string,
    projectId: string,
    loadType: TLoader
  ) => Promise<TIssuesResponse | undefined>;
  fetchNextIssues: (
    workspaceSlug: string,
    projectId: string,
    groupId?: string,
    subGroupId?: string
  ) => Promise<TIssuesResponse | undefined>;

  createIssue: (workspaceSlug: string, projectId: string, data: Partial<TIssue>) => Promise<TIssue>;
  updateIssue: (workspaceSlug: string, projectId: string, issueId: string, data: Partial<TIssue>) => Promise<void>;
  archiveIssue: (workspaceSlug: string, projectId: string, issueId: string) => Promise<void>;
  quickAddIssue: (workspaceSlug: string, projectId: string, data: TIssue) => Promise<TIssue | undefined>;
  removeBulkIssues: (workspaceSlug: string, projectId: string, issueIds: string[]) => Promise<void>;
  archiveBulkIssues: (workspaceSlug: string, projectId: string, issueIds: string[]) => Promise<void>;
  bulkUpdateProperties: (workspaceSlug: string, projectId: string, data: TBulkOperationsPayload) => Promise<void>;
}

export class ProjectIssues extends BaseIssuesStore implements IProjectIssues {
  viewFlags = {
    enableQuickAdd: true,
    enableIssueCreation: true,
    enableInlineEditing: true,
  };
  router;

  // filter store
  issueFilterStore: IProjectIssuesFilter;

  // Browser cache (null when unavailable: the store then behaves exactly as before)
  private cacheSession: ProjectIssueCacheSession | null = null;
  // Increments on every list load so late results of an older load are ignored
  private loadToken = 0;

  constructor(_rootStore: IIssueRootStore, issueFilterStore: IProjectIssuesFilter) {
    super(_rootStore, issueFilterStore);
    makeObservable(this, {
      fetchIssues: action,
      fetchNextIssues: action,
      fetchIssuesWithExistingPagination: action,

      quickAddIssue: action,
    });
    // filter store
    this.issueFilterStore = issueFilterStore;
    this.router = _rootStore.rootStore.router;
  }

  /**
   * Fetches the project details
   * @param workspaceSlug
   * @param projectId
   */
  fetchParentStats = async (workspaceSlug: string, projectId?: string) => {
    if (projectId) void this.rootIssueStore.rootStore.projectRoot.project.fetchProjectDetails(workspaceSlug, projectId);
  };

  /** */
  updateParentStats = () => {};

  /**
   * This method is called to fetch the first issues of pagination
   * @param workspaceSlug
   * @param projectId
   * @param loadType
   * @param options
   * @returns
   */
  fetchIssues = async (
    workspaceSlug: string,
    projectId: string,
    loadType: TLoader = "init-loader",
    options: IssuePaginationOptions,
    isExistingPaginationOptions: boolean = false
  ) => {
    const token = ++this.loadToken;
    const isCurrentLoad = () => token === this.loadToken;
    const params = this.issueFilterStore?.getFilterParams(options, projectId, undefined, undefined, undefined);
    try {
      const session = await this.openCacheSession(workspaceSlug, projectId);
      if (!isCurrentLoad()) return undefined;

      // 1. Render the cached snapshot of this view immediately, before any request.
      const cached = session ? await session.readView(params).catch(() => undefined) : undefined;
      if (!isCurrentLoad()) return undefined;
      if (cached) {
        this.onfetchIssues(cached.response, options, workspaceSlug, projectId, undefined, !isExistingPaginationOptions);

        // 2. Fetch only what changed (plus every deleted/archived id) and apply it.
        const result = await session?.sync({ includeAllDeleted: true });
        if (!isCurrentLoad()) return cached.response;
        if (result) this.applyCacheSync(result);
        if (result && !result.hasChanges && !cached.stale) {
          this.startCachePolling(workspaceSlug, projectId);
          return cached.response;
        }
        // Something changed: regroup from the server below without blanking the screen.
      } else {
        runInAction(() => {
          this.setLoader(loadType);
          this.clear(!isExistingPaginationOptions); // clear while fetching from server.
        });
      }

      const response = await this.issueService.getIssues(workspaceSlug, projectId, params, {
        signal: this.controller.signal,
      });
      if (!isCurrentLoad()) return response;

      this.onfetchIssues(response, options, workspaceSlug, projectId, undefined, !isExistingPaginationOptions);
      if (session) {
        // First visit establishes the sync watermark; the snapshot is written after it so
        // that it is not immediately considered stale.
        void (async () => {
          if (!cached) await session.sync({ includeAllDeleted: true });
          await session.writeView(params, response);
        })().catch(() => undefined);
        this.startCachePolling(workspaceSlug, projectId);
      }
      return response;
    } catch (error) {
      // A newer load cancelled this one (clear() aborts its request) and owns the loader now.
      if (!isCurrentLoad()) return undefined;
      this.setLoader(undefined);
      throw error;
    }
  };

  private openCacheSession = async (workspaceSlug: string, projectId: string) => {
    const session = await openProjectCacheSession(
      this.rootIssueStore.rootStore.user.data?.id,
      workspaceSlug,
      projectId
    ).catch(() => null);
    if (this.cacheSession && this.cacheSession !== session) this.cacheSession.stopPolling();
    this.cacheSession = session;
    return session;
  };

  /** Applies a sync result to the store: changed rows into the issue map, removed ids out of the lists. */
  private applyCacheSync = (result: { changed: Partial<TIssue>[]; removedIds: string[]; accessLost: boolean }) => {
    if (result.accessLost) {
      this.clear();
      return;
    }
    if (result.changed.length) this.rootIssueStore.issues.addIssue(result.changed as TIssue[]);
    if (result.removedIds.length)
      runInAction(() => {
        result.removedIds.forEach((issueId) => this.removeIssueFromList(issueId));
      });
  };

  /** Re-sync on focus and every 60 s while visible; regroup from the server only when something changed. */
  private startCachePolling = (workspaceSlug: string, projectId: string) => {
    const session = this.cacheSession;
    if (!session?.matches(workspaceSlug, projectId)) return;
    session.startPolling(async () => {
      if (this.router.workspaceSlug !== workspaceSlug || this.router.projectId !== projectId) {
        session.stopPolling();
        return;
      }
      const result = await session.sync();
      if (!result || this.cacheSession !== session) return;
      this.applyCacheSync(result);
      if (result.hasChanges && !result.accessLost && this.paginationOptions) {
        await this.refreshViewFromServer(workspaceSlug, projectId, session);
      }
    });
  };

  /** Refetches the current view (first page) so grouping and order reflect the synced changes. */
  private refreshViewFromServer = async (
    workspaceSlug: string,
    projectId: string,
    session: ProjectIssueCacheSession
  ) => {
    const options = this.paginationOptions;
    if (!options) return;
    const token = ++this.loadToken;
    const params = this.issueFilterStore?.getFilterParams(options, projectId, undefined, undefined, undefined);
    const response = await this.issueService.getIssues(workspaceSlug, projectId, params);
    if (token !== this.loadToken) return;
    this.onfetchIssues(response, options, workspaceSlug, projectId, undefined, false);
    await session.writeView(params, response);
  };

  /**
   * This method is called subsequent pages of pagination
   * if groupId/subgroupId is provided, only that specific group's next page is fetched
   * else all the groups' next page is fetched
   * @param workspaceSlug
   * @param projectId
   * @param groupId
   * @param subGroupId
   * @returns
   */
  fetchNextIssues = async (workspaceSlug: string, projectId: string, groupId?: string, subGroupId?: string) => {
    const cursorObject = this.getPaginationData(groupId, subGroupId);
    // if there are no pagination options and the next page results do not exist the return
    if (!this.paginationOptions || (cursorObject && !cursorObject?.nextPageResults)) return;
    try {
      // set Loader
      this.setLoader("pagination", groupId, subGroupId);

      // get params from stored pagination options
      const params = this.issueFilterStore?.getFilterParams(
        this.paginationOptions,
        projectId,
        this.getNextCursor(groupId, subGroupId),
        groupId,
        subGroupId
      );
      // call the fetch issues API with the params for next page in issues
      const response = await this.issueService.getIssues(workspaceSlug, projectId, params);

      // after the next page of issues are fetched, call the base method to process the response
      this.onfetchNexIssues(response, groupId, subGroupId);
      return response;
    } catch (error) {
      // set Loader as undefined if errored out
      this.setLoader(undefined, groupId, subGroupId);
      throw error;
    }
  };

  /**
   * This Method exists to fetch the first page of the issues with the existing stored pagination
   * This is useful for refetching when filters, groupBy, orderBy etc changes
   * @param workspaceSlug
   * @param projectId
   * @param loadType
   * @returns
   */
  fetchIssuesWithExistingPagination = async (
    workspaceSlug: string,
    projectId: string,
    loadType: TLoader = "mutation"
  ) => {
    if (!this.paginationOptions) return;
    return await this.fetchIssues(workspaceSlug, projectId, loadType, this.paginationOptions, true);
  };

  /**
   * Override inherited create issue, to update list only if user is on current project
   * @param workspaceSlug
   * @param projectId
   * @param data
   * @returns
   */
  override createIssue = async (workspaceSlug: string, projectId: string, data: Partial<TIssue>) => {
    const response = await super.createIssue(workspaceSlug, projectId, data, "", projectId === this.router.projectId);
    return response;
  };

  // Using aliased names as they cannot be overridden in other stores
  archiveBulkIssues = this.bulkArchiveIssues;
  quickAddIssue = this.issueQuickAdd;
  updateIssue = this.issueUpdate;
  archiveIssue = this.issueArchive;
}
