// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { projectIdentifierSanitizer } from "@incursion/utils";
import { AGILE_MODE, SIMPLE_MODE, newProjectFeatures } from "./workspace-mode";

/** What a project can list in the sidebar, in its order there. Its pages and goals are in Docs instead. */
export type TTool = "items" | "cycles" | "views" | "intake" | "agile" | "budget";

export const EVERY_TOOL: TTool[] = ["items", "cycles", "views", "intake", "agile", "budget"];

export type TProjectKind = "product" | "requests" | "list" | "all";
type TKind = {
  key: TProjectKind;
  title: string;
  about: string;
  /** Turned on besides work items, pages and intake, which every project has; `all` leaves every feature on. */
  adds: Partial<Record<"cycle_view" | "issue_views_view", true>>;
  /** Shown as hints in the empty fields, never created. */
  examples: [string, string, string];
};

/** What the guided setup asks a first project to be for. Each only picks what starts switched on. */
export const PROJECT_KINDS: TKind[] = [
  {
    key: "product",
    title: "Build a product",
    about: "Cycles to plan in rounds, and views to save your filters.",
    adds: { cycle_view: true, issue_views_view: true },
    examples: ["Design the sign-up page", "Fix the slow search", "Write the release notes"],
  },
  {
    key: "requests",
    title: "Handle bugs and requests",
    about: "New ones wait in Intake until someone accepts them.",
    adds: { issue_views_view: true },
    examples: ["Button does nothing on phones", "Add an export to CSV", "Reply to the open tickets"],
  },
  {
    key: "list",
    title: "Keep a simple list",
    about: "Work items and pages, nothing to learn first.",
    adds: {},
    examples: ["Call the accountant", "Order new laptops", "Plan the team day"],
  },
  {
    key: "all",
    title: "Turn everything on",
    about: "Adds epics, goals, a budget and agile planning too.",
    adds: {},
    examples: ["Plan the next sprint", "Write the first epic", "Set this quarter's goals"],
  },
];

/** The feature switches a new project of this kind is created with. */
export const kindFeatures = (kind: TProjectKind) => ({
  ...newProjectFeatures(kind === "all" ? AGILE_MODE : SIMPLE_MODE),
  ...PROJECT_KINDS.find(({ key }) => key === kind)!.adds,
});

/** The tools a new project of this kind starts with. */
export const kindTools = (kind: TProjectKind): TTool[] => {
  if (kind === "all") return EVERY_TOOL;
  const { adds } = PROJECT_KINDS.find(({ key }) => key === kind)!;
  const isOn: Partial<Record<TTool, boolean>> = {
    items: true,
    cycles: adds.cycle_view,
    views: adds.issue_views_view,
    intake: true,
  };
  return EVERY_TOOL.filter((tool) => isOn[tool]);
};

/** The short code in front of each work item's number, from the project's name: "Mobile app" → MOBILEAPP. */
export const identifierFrom = (name: string) =>
  projectIdentifierSanitizer(name).slice(0, 10).toUpperCase() || "PROJECT";
