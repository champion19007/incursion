/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Settings > General > Mode: how much of the app a workspace shows (apps/edge auth schema v16).
// Startup is lean like Linear, Enterprise is complete like Jira, Combined shows both. A mode only
// hides; nothing is deleted, and pages stay reachable by their address.

export type TWorkspaceMode = "startup" | "combined" | "enterprise";

/**
 * Project features (navigation item keys) each mode hides, so each idea appears once. The value is
 * the feature that replaces it: the item hides only while that one is on in the project, so a
 * project never loses its only sprint tool. null: hidden whatever else is on.
 */
const HIDDEN: Record<TWorkspaceMode, Readonly<Record<string, string | null>>> = {
  // Cycles and Initiatives do the planning; the Jira-style backlog, goals, boards and costs go.
  startup: { agile: "cycles", planning: null, boards: null, costs: null },
  combined: {},
  // Agile planning's sprints replace Cycles.
  enterprise: { cycles: "agile" },
};

export const workspaceModeOf = (value: unknown): TWorkspaceMode =>
  value === "startup" || value === "enterprise" ? value : "combined";

/** Whether the mode hides `key`, given the features switched on in this project. */
export const isHiddenInMode = (mode: unknown, key: string, enabled: readonly string[]) => {
  const rules = HIDDEN[workspaceModeOf(mode)];
  if (!(key in rules)) return false;
  const replacement = rules[key];
  return replacement === null || enabled.includes(replacement);
};

export const WORKSPACE_MODE_OPTIONS: { value: TWorkspaceMode; title: string; description: string }[] = [
  {
    value: "startup",
    title: "Startup",
    description: "Lean and fast, like Linear: cycles, initiatives and a short sidebar.",
  },
  {
    value: "combined",
    title: "Combined",
    description: "Everything from both: cycles and sprints, initiatives and goals, boards and costs.",
  },
  {
    value: "enterprise",
    title: "Enterprise",
    description: "Complete, like Jira: backlog and sprints, goals, boards, budgets and admin controls.",
  },
];
