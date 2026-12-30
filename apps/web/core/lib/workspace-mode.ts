/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// The two layouts: Simple (a short sidebar for people new to tools like this) and Project manager
// (every tool a PM reaches for: sprints, epics, backlog, views, goals, budget, status, reports,
// automations and initiatives). Each person has their own (lib/layout-choice.ts, set by the welcome
// question and Settings › Preferences); the workspace's stored mode is only the default until they
// choose. A layout only hides; nothing is deleted, and pages stay reachable by their address.
// Internally the Project manager layout is still the "agile" kind.
//
// Stored values come from the earlier three modes (apps/edge auth schema v16) and are kept, so no
// migration is needed: "startup" is Simple, "enterprise" is Agile, and the old default "combined"
// behaves as Agile.

export type TWorkspaceMode = "startup" | "combined" | "enterprise";
export type TModeKind = "simple" | "agile";

export const SIMPLE_MODE: TWorkspaceMode = "startup";
export const AGILE_MODE: TWorkspaceMode = "enterprise";

/** A workspace's mode as saved, or "combined" when nothing valid is. */
export const workspaceModeOf = (value: unknown): TWorkspaceMode =>
  value === "startup" || value === "enterprise" ? value : "combined";

/** Which of the two layouts a mode uses. */
export const modeKind = (value: unknown): TModeKind => (workspaceModeOf(value) === "startup" ? "simple" : "agile");

/**
 * A project's own Features switches decide what its sidebar shows, in either layout. The Simple
 * layout only starts a new project with less turned on: work items, pages and intake.
 */
const OFF_IN_NEW_SIMPLE_PROJECTS = {
  cycle_view: false,
  module_view: false,
  issue_views_view: false,
  agile_view: false,
  planning_view: false,
  boards_view: false,
  costs_view: false,
} as const;

/** Which features a new project starts without. */
export const newProjectFeatures = (mode: unknown) => (modeKind(mode) === "simple" ? OFF_IN_NEW_SIMPLE_PROJECTS : {});

/**
 * The Agile planning views listed under it in the sidebar. The rest (Kanban, Sprints, Timeline,
 * Team, Wiki, Archive, Settings) stay as tabs on the page: they repeat Work items, Cycles, Pages and
 * Archives, so listing them again only made the sidebar long.
 */
export const SIDEBAR_AGILE_VIEWS: ReadonlySet<string> = new Set(["backlog", "epics", "status", "reports"]);

export const WORKSPACE_MODE_OPTIONS: { value: TWorkspaceMode; kind: TModeKind; title: string; description: string }[] =
  [
    {
      value: SIMPLE_MODE,
      kind: "simple",
      title: "Simple",
      description: "New projects start with just work items, pages and intake. Turn on more in a project's Features.",
    },
    {
      value: AGILE_MODE,
      kind: "agile",
      title: "Project manager",
      description: "New projects start with cycles, views, agile planning, goals and budget turned on.",
    },
  ];
