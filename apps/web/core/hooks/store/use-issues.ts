/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useContext } from "react";
import type { TIssueMap } from "@incursion/types";
import { EIssuesStoreType } from "@incursion/types";
import { StoreContext } from "@/lib/store-context";
import type { IIssueRootStore } from "@/store/issue/root.store";
import type { IArchivedIssues, IArchivedIssuesFilter } from "@/store/issue/archived";
import type { IWorkspaceIssues } from "@/store/issue/workspace/issue.store";
import type { ICycleIssues, ICycleIssuesFilter } from "@/store/issue/cycle";
import type { IModuleIssues, IModuleIssuesFilter } from "@/store/issue/module";
import type { IProfileIssues, IProfileIssuesFilter } from "@/store/issue/profile";
import type { IProjectIssues, IProjectIssuesFilter } from "@/store/issue/project";
import type { IProjectViewIssues, IProjectViewIssuesFilter } from "@/store/issue/project-views";
import type { IWorkspaceIssuesFilter } from "@/store/issue/workspace";
import type { IWorkspaceDraftIssues, IWorkspaceDraftIssuesFilter } from "@/store/issue/workspace-draft";

type defaultIssueStore = {
  issueMap: TIssueMap;
};

export type TStoreIssues = {
  [EIssuesStoreType.GLOBAL]: defaultIssueStore & {
    issues: IWorkspaceIssues;
    issuesFilter: IWorkspaceIssuesFilter;
  };
  [EIssuesStoreType.WORKSPACE_DRAFT]: defaultIssueStore & {
    issues: IWorkspaceDraftIssues;
    issuesFilter: IWorkspaceDraftIssuesFilter;
  };
  [EIssuesStoreType.PROFILE]: defaultIssueStore & {
    issues: IProfileIssues;
    issuesFilter: IProfileIssuesFilter;
  };
  [EIssuesStoreType.TEAM]: defaultIssueStore & {
    issues: IProjectIssues;
    issuesFilter: IProjectIssuesFilter;
  };
  [EIssuesStoreType.PROJECT]: defaultIssueStore & {
    issues: IProjectIssues;
    issuesFilter: IProjectIssuesFilter;
  };
  [EIssuesStoreType.CYCLE]: defaultIssueStore & {
    issues: ICycleIssues;
    issuesFilter: ICycleIssuesFilter;
  };
  [EIssuesStoreType.MODULE]: defaultIssueStore & {
    issues: IModuleIssues;
    issuesFilter: IModuleIssuesFilter;
  };
  [EIssuesStoreType.TEAM_VIEW]: defaultIssueStore & {
    issues: IProjectViewIssues;
    issuesFilter: IProjectViewIssuesFilter;
  };
  [EIssuesStoreType.PROJECT_VIEW]: defaultIssueStore & {
    issues: IProjectViewIssues;
    issuesFilter: IProjectViewIssuesFilter;
  };
  [EIssuesStoreType.ARCHIVED]: defaultIssueStore & {
    issues: IArchivedIssues;
    issuesFilter: IArchivedIssuesFilter;
  };
  [EIssuesStoreType.DEFAULT]: defaultIssueStore & {
    issues: IProjectIssues;
    issuesFilter: IProjectIssuesFilter;
  };
  [EIssuesStoreType.EPIC]: defaultIssueStore & {
    issues: IProjectIssues;
    issuesFilter: IProjectIssuesFilter;
  };
  [EIssuesStoreType.TEAM_PROJECT_WORK_ITEMS]: defaultIssueStore & {
    issues: IProjectIssues;
    issuesFilter: IProjectIssuesFilter;
  };
};

/** The two stores behind each kind of work item list: the items, and the filters on them. */
const storesOf = (root: IIssueRootStore, storeType: EIssuesStoreType | undefined) => {
  switch (storeType) {
    case EIssuesStoreType.GLOBAL:
      return { issues: root.workspaceIssues, issuesFilter: root.workspaceIssuesFilter };
    case EIssuesStoreType.WORKSPACE_DRAFT:
      return { issues: root.workspaceDraftIssues, issuesFilter: root.workspaceDraftIssuesFilter };
    case EIssuesStoreType.PROFILE:
      return { issues: root.profileIssues, issuesFilter: root.profileIssuesFilter };
    case EIssuesStoreType.TEAM:
      return { issues: root.teamIssues, issuesFilter: root.teamIssuesFilter };
    case EIssuesStoreType.CYCLE:
      return { issues: root.cycleIssues, issuesFilter: root.cycleIssuesFilter };
    case EIssuesStoreType.MODULE:
      return { issues: root.moduleIssues, issuesFilter: root.moduleIssuesFilter };
    case EIssuesStoreType.TEAM_VIEW:
      return { issues: root.teamViewIssues, issuesFilter: root.teamViewIssuesFilter };
    case EIssuesStoreType.PROJECT_VIEW:
      return { issues: root.projectViewIssues, issuesFilter: root.projectViewIssuesFilter };
    case EIssuesStoreType.ARCHIVED:
      return { issues: root.archivedIssues, issuesFilter: root.archivedIssuesFilter };
    case EIssuesStoreType.EPIC:
      return { issues: root.projectEpics, issuesFilter: root.projectEpicsFilter };
    case EIssuesStoreType.TEAM_PROJECT_WORK_ITEMS:
      return { issues: root.teamProjectWorkItems, issuesFilter: root.teamProjectWorkItemsFilter };
    default:
      return { issues: root.projectIssues, issuesFilter: root.projectIssuesFilter };
  }
};

/** The stores for one kind of work item list (a project's when none is named), and every loaded work item. */
export const useIssues = <T extends EIssuesStoreType>(storeType?: T): TStoreIssues[T] => {
  const context = useContext(StoreContext);
  if (context === undefined) throw new Error("useIssues must be used within StoreProvider");
  return { issueMap: context.issue.issues.issuesMap, ...storesOf(context.issue, storeType) } as TStoreIssues[T];
};
