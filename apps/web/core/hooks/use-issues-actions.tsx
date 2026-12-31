/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useContext, useMemo } from "react";
import { useParams } from "next/navigation";
import type { TSupportedFilterTypeForUpdate } from "@incursion/constants";
import { EDraftIssuePaginationType } from "@incursion/constants";
import type {
  IIssueDisplayFilterOptions,
  IIssueDisplayProperties,
  IssuePaginationOptions,
  TIssue,
  TIssuesResponse,
  TLoader,
  TProfileViews,
  TSupportedFilterForUpdate,
} from "@incursion/types";
import { EIssuesStoreType } from "@incursion/types";
import { StoreContext } from "@/lib/store-context";
import type { IProjectIssues, IProjectIssuesFilter } from "@/store/issue/project";
import type { IIssueRootStore } from "@/store/issue/root.store";

type TProjectId = string | undefined | null;

/** What a list of work items can do. A list leaves out what it does not offer, and its screen hides the button. */
export interface IssueActions {
  fetchIssues: (
    loadType: TLoader,
    options: IssuePaginationOptions,
    viewId?: string
  ) => Promise<TIssuesResponse | undefined>;
  fetchNextIssues: (groupId?: string, subGroupId?: string) => Promise<TIssuesResponse | undefined>;
  removeIssue: (projectId: TProjectId, issueId: string) => Promise<void>;
  createIssue?: (projectId: TProjectId, data: Partial<TIssue>) => Promise<TIssue | undefined>;
  quickAddIssue?: (projectId: TProjectId, data: TIssue) => Promise<TIssue | undefined>;
  updateIssue?: (projectId: TProjectId, issueId: string, data: Partial<TIssue>) => Promise<void>;
  removeIssueFromView?: (projectId: TProjectId, issueId: string) => Promise<void>;
  archiveIssue?: (projectId: TProjectId, issueId: string) => Promise<void>;
  restoreIssue?: (projectId: TProjectId, issueId: string) => Promise<void>;
  updateFilters: (
    projectId: string,
    filterType: TSupportedFilterTypeForUpdate,
    filters: TSupportedFilterForUpdate
  ) => Promise<void>;
}

/** The ids in the page's address. A page has only some of them; an action that needs a missing one does nothing. */
type TIds = {
  slug?: string;
  projectId?: string;
  cycleId?: string;
  moduleId?: string;
  viewId?: string;
  globalViewId?: string;
  userId?: string;
};

/** The changes every list makes the same way, whichever list the work item was opened from. */
const changes = (issues: Pick<IProjectIssues, "updateIssue" | "removeIssue" | "archiveIssue">, slug?: string) => ({
  updateIssue: async (projectId: TProjectId, issueId: string, data: Partial<TIssue>) => {
    if (slug && projectId) await issues.updateIssue(slug, projectId, issueId, data);
  },
  removeIssue: async (projectId: TProjectId, issueId: string) => {
    if (slug && projectId) await issues.removeIssue(slug, projectId, issueId);
  },
  archiveIssue: async (projectId: TProjectId, issueId: string) => {
    if (slug && projectId) await issues.archiveIssue(slug, projectId, issueId);
  },
});

/** Adding work items to a list that belongs to no cycle or module. */
const additions = (issues: Pick<IProjectIssues, "createIssue" | "quickAddIssue">, slug?: string) => ({
  createIssue: async (projectId: TProjectId, data: Partial<TIssue>) =>
    slug && projectId ? issues.createIssue(slug, projectId, data) : undefined,
  quickAddIssue: async (projectId: TProjectId, data: TIssue) =>
    slug && projectId ? issues.quickAddIssue(slug, projectId, data) : undefined,
});

/** A project's work items, or its epics. */
const projectActions = (
  issues: IProjectIssues,
  issuesFilter: IProjectIssuesFilter,
  { slug, projectId }: TIds
): IssueActions => ({
  ...changes(issues, slug),
  ...additions(issues, slug),
  fetchIssues: async (loadType, options) =>
    slug && projectId ? issues.fetchIssues(slug, projectId, loadType, options) : undefined,
  fetchNextIssues: async (groupId, subGroupId) =>
    slug && projectId ? issues.fetchNextIssues(slug, projectId, groupId, subGroupId) : undefined,
  updateFilters: async (project, filterType, filters) => {
    if (slug) await issuesFilter.updateFilters(slug, project, filterType, filters);
  },
});

/** An iteration's work items. New ones join the iteration. */
const cycleActions = (root: IIssueRootStore, { slug, projectId, cycleId }: TIds): IssueActions => {
  const { cycleIssues: issues, cycleIssuesFilter: issuesFilter } = root;
  return {
    ...changes(issues, slug),
    // The page says which iteration to load, as it can differ from the address while switching.
    fetchIssues: async (loadType, options, cycle) =>
      slug && projectId && cycle ? issues.fetchIssues(slug, projectId, loadType, options, cycle) : undefined,
    fetchNextIssues: async (groupId, subGroupId) =>
      slug && projectId && cycleId ? issues.fetchNextIssues(slug, projectId, cycleId, groupId, subGroupId) : undefined,
    createIssue: async (project, data) =>
      slug && project && cycleId ? issues.createIssue(slug, project, data, cycleId) : undefined,
    quickAddIssue: async (project, data) =>
      slug && project && cycleId ? issues.quickAddIssue(slug, project, data, cycleId) : undefined,
    removeIssueFromView: async (project, issueId) => {
      if (slug && project && cycleId) await issues.removeIssueFromCycle(slug, project, cycleId, issueId);
    },
    updateFilters: async (project, filterType, filters) => {
      if (slug && cycleId) await issuesFilter.updateFilters(slug, project, filterType, filters, cycleId);
    },
  };
};

/** A module's work items. New ones join the module. */
const moduleActions = (root: IIssueRootStore, { slug, projectId, moduleId }: TIds): IssueActions => {
  const { moduleIssues: issues, moduleIssuesFilter: issuesFilter } = root;
  return {
    ...changes(issues, slug),
    fetchIssues: async (loadType, options, module) =>
      slug && projectId && module ? issues.fetchIssues(slug, projectId, loadType, options, module) : undefined,
    fetchNextIssues: async (groupId, subGroupId) =>
      slug && projectId && moduleId
        ? issues.fetchNextIssues(slug, projectId, moduleId, groupId, subGroupId)
        : undefined,
    createIssue: async (project, data) =>
      slug && project && moduleId ? issues.createIssue(slug, project, data, moduleId) : undefined,
    quickAddIssue: async (project, data) =>
      slug && project && moduleId ? issues.quickAddIssue(slug, project, data, moduleId) : undefined,
    removeIssueFromView: async (project, issueId) => {
      if (slug && project && moduleId) await issues.removeIssuesFromModule(slug, project, moduleId, [issueId]);
    },
    updateFilters: async (project, filterType, filters) => {
      if (slug && moduleId) await issuesFilter.updateFilters(slug, project, filterType, filters, moduleId);
    },
  };
};

/** A saved view of one project. */
const projectViewActions = (root: IIssueRootStore, { slug, projectId, viewId }: TIds): IssueActions => {
  const { projectViewIssues: issues, projectViewIssuesFilter: issuesFilter } = root;
  return {
    ...changes(issues, slug),
    ...additions(issues, slug),
    fetchIssues: async (loadType, options, view) =>
      slug && projectId && view ? issues.fetchIssues(slug, projectId, view, loadType, options) : undefined,
    fetchNextIssues: async (groupId, subGroupId) =>
      slug && projectId && viewId ? issues.fetchNextIssues(slug, projectId, viewId, groupId, subGroupId) : undefined,
    updateFilters: async (project, filterType, filters) => {
      if (slug && viewId) await issuesFilter.updateFilters(slug, project, filterType, filters, viewId);
    },
  };
};

/** The work items on someone's profile. No quick add: there is no project to add to. */
const profileActions = (root: IIssueRootStore, { slug, userId }: TIds): IssueActions => {
  const { profileIssues: issues, profileIssuesFilter: issuesFilter } = root;
  return {
    ...changes(issues, slug),
    fetchIssues: async (loadType, options, view) =>
      slug && userId && view ? issues.fetchIssues(slug, userId, loadType, options, view as TProfileViews) : undefined,
    fetchNextIssues: async (groupId, subGroupId) =>
      slug && userId ? issues.fetchNextIssues(slug, userId, groupId, subGroupId) : undefined,
    createIssue: async (project, data) => (slug && project ? issues.createIssue(slug, project, data) : undefined),
    updateFilters: async (project, filterType, filters) => {
      if (slug && userId) await issuesFilter.updateFilters(slug, project, filterType, filters, userId);
    },
  };
};

/** A project's archive: work items can only be restored or deleted. */
const archivedActions = (root: IIssueRootStore, { slug, projectId }: TIds): IssueActions => {
  const { archivedIssues: issues, archivedIssuesFilter: issuesFilter } = root;
  return {
    fetchIssues: async (loadType, options) =>
      slug && projectId ? issues.fetchIssues(slug, projectId, loadType, options) : undefined,
    fetchNextIssues: async (groupId, subGroupId) =>
      slug && projectId ? issues.fetchNextIssues(slug, projectId, groupId, subGroupId) : undefined,
    removeIssue: async (project, issueId) => {
      if (slug && project) await issues.removeIssue(slug, project, issueId);
    },
    restoreIssue: async (project, issueId) => {
      if (slug && project) await issues.restoreIssue(slug, project, issueId);
    },
    updateFilters: async (project, filterType, filters) => {
      if (slug) await issuesFilter.updateFilters(slug, project, filterType, filters);
    },
  };
};

/** A view across the whole workspace. No quick add and no archiving from here. */
const workspaceViewActions = (root: IIssueRootStore, { slug, globalViewId }: TIds): IssueActions => {
  const { workspaceIssues: issues, workspaceIssuesFilter: issuesFilter } = root;
  const { updateIssue, removeIssue } = changes(issues, slug);
  return {
    updateIssue,
    removeIssue,
    fetchIssues: async (loadType, options) =>
      slug && globalViewId ? issues.fetchIssues(slug, globalViewId, loadType, options) : undefined,
    fetchNextIssues: async (groupId, subGroupId) =>
      slug && globalViewId ? issues.fetchNextIssues(slug, globalViewId, groupId, subGroupId) : undefined,
    createIssue: async (project, data) => (slug && project ? issues.createIssue(slug, project, data) : undefined),
    updateFilters: async (project, filterType, filters) => {
      if (slug && globalViewId) await issuesFilter.updateFilters(slug, project, filterType, filters, globalViewId);
    },
  };
};

/** Drafts, which belong to the workspace until they are published. */
const draftActions = (root: IIssueRootStore, { slug, globalViewId }: TIds) => {
  const { workspaceDraftIssues: issues, workspaceDraftIssuesFilter: issuesFilter } = root;
  return {
    fetchIssues: async (loadType: TLoader) =>
      slug ? issues.fetchIssues(slug, loadType, EDraftIssuePaginationType.INIT) : undefined,
    fetchNextIssues: async () =>
      slug ? issues.fetchIssues(slug, "pagination", EDraftIssuePaginationType.NEXT) : undefined,
    createIssue: async (projectId: TProjectId, data: Partial<TIssue>) =>
      slug && projectId ? issues.createIssue(slug, data) : undefined,
    updateIssue: async (projectId: TProjectId, issueId: string, data: Partial<TIssue>) =>
      slug && projectId ? issues.updateIssue(slug, issueId, data) : undefined,
    removeIssue: async (projectId: TProjectId, issueId: string) => {
      if (slug && projectId) await issues.removeIssue(issueId);
    },
    updateFilters: async (
      _projectId: string,
      filterType: TSupportedFilterTypeForUpdate,
      filters: TSupportedFilterForUpdate
    ) => {
      if (slug && globalViewId)
        await issuesFilter.updateFilters(
          slug,
          filterType,
          filters as IIssueDisplayFilterOptions | IIssueDisplayProperties
        );
    },
  };
};

const actionsFor = (root: IIssueRootStore, storeType: EIssuesStoreType, ids: TIds): IssueActions => {
  switch (storeType) {
    case EIssuesStoreType.PROJECT_VIEW:
      return projectViewActions(root, ids);
    case EIssuesStoreType.PROFILE:
      return profileActions(root, ids);
    case EIssuesStoreType.ARCHIVED:
      return archivedActions(root, ids);
    case EIssuesStoreType.CYCLE:
      return cycleActions(root, ids);
    case EIssuesStoreType.MODULE:
      return moduleActions(root, ids);
    case EIssuesStoreType.GLOBAL:
      return workspaceViewActions(root, ids);
    case EIssuesStoreType.WORKSPACE_DRAFT:
      // @ts-expect-error a draft has fewer fields than a work item
      return draftActions(root, ids);
    case EIssuesStoreType.EPIC:
      return projectActions(root.projectEpics, root.projectEpicsFilter, ids);
    default:
      return projectActions(root.projectIssues, root.projectIssuesFilter, ids);
  }
};

/** What can be done in this kind of list, for the workspace, project, iteration... in the page's address. */
export const useIssuesActions = (storeType: EIssuesStoreType): IssueActions => {
  const context = useContext(StoreContext);
  if (context === undefined) throw new Error("useIssuesActions must be used within StoreProvider");
  const params = useParams();
  const slug = params.workspaceSlug?.toString();
  const projectId = params.projectId?.toString();
  const cycleId = params.cycleId?.toString();
  const moduleId = params.moduleId?.toString();
  const viewId = params.viewId?.toString();
  const globalViewId = params.globalViewId?.toString();
  const userId = params.userId?.toString();
  // The same functions until the address changes, so lists do not load again on every render.
  return useMemo(
    () => actionsFor(context.issue, storeType, { slug, projectId, cycleId, moduleId, viewId, globalViewId, userId }),
    [context.issue, storeType, slug, projectId, cycleId, moduleId, viewId, globalViewId, userId]
  );
};
