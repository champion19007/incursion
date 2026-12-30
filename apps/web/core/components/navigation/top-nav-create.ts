// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What the top bar's Create button offers: the main part follows the page (createActionFor), the
// arrow lists everything else the user may create here.

import { createActionFor } from "@/components/workspace/sidebar/create-action";
import type { TCreateKind } from "@/components/workspace/sidebar/create-action";

export type TTopNavCreateKind = TCreateKind | "invite";

export type TTopNavCreateItem = {
  kind: TTopNavCreateKind;
  label: string;
  /** Keys Power-K already binds to this (power-k/config/creation/command.ts), pressed one after another. */
  keys?: string;
};

type TProjectFeatures = {
  cycle_view?: boolean;
  module_view?: boolean;
  page_view?: boolean;
  issue_views_view?: boolean;
};

export type TTopNavCreateInput = {
  pathname: string;
  params: Parameters<typeof createActionFor>[1];
  /** Workspace admin or member. */
  isWorkspaceMember: boolean;
  isWorkspaceAdmin: boolean;
  hasJoinedProjects: boolean;
  /** The current project, only when the user may create in it. */
  project?: TProjectFeatures;
};

/** What the Create button offers on this page. */
export const topNavCreateMenu = (input: TTopNavCreateInput) => {
  const { isWorkspaceMember, isWorkspaceAdmin, hasJoinedProjects, project } = input;
  // Workspace admins and members who have joined at least one project.
  const canCreateWorkItem = isWorkspaceMember && hasJoinedProjects;
  const items: (TTopNavCreateItem | false | undefined)[] = [
    canCreateWorkItem && { kind: "work_item", label: "New work item", keys: "c" },
    project?.cycle_view && { kind: "cycle", label: "New cycle", keys: "nc" },
    project?.module_view && { kind: "module", label: "New module", keys: "nm" },
    project?.page_view && { kind: "page", label: "New page", keys: "nd" },
    project?.issue_views_view && { kind: "view", label: "New view", keys: "nv" },
    isWorkspaceMember && { kind: "project", label: "New project", keys: "np" },
    isWorkspaceAdmin && { kind: "invite", label: "Invite members" },
  ];
  return {
    primary: (() => {
      const action = createActionFor(input.pathname, input.params);
      // Members without a joined project can still start one, so only work items need a project.
      return { ...action, disabled: action.kind === "project" ? !isWorkspaceMember : !canCreateWorkItem };
    })(),
    items: items.filter((item): item is TTopNavCreateItem => Boolean(item)),
  };
};
