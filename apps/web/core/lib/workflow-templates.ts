// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { TStateGroups } from "@incursion/types";

type TTemplateState = { name: string; group: TStateGroups; color: string };

/**
 * Ready-made workflows, as Shortcut sets them up: each becomes a workflow of its own in a project,
 * with its own states in board order, so its work items stay apart from the other workflows'.
 */
export const WORKFLOW_TEMPLATES: Record<string, TTemplateState[]> = {
  Engineering: [
    { name: "Backlog", group: "backlog", color: "#9aa0ac" },
    { name: "Unscheduled", group: "unstarted", color: "#8b8fa3" },
    { name: "Ready for Development", group: "unstarted", color: "#3b82f6" },
    { name: "In Development", group: "started", color: "#f59e0b" },
    { name: "Ready for Review", group: "started", color: "#a855f7" },
    { name: "Ready for Deploy", group: "started", color: "#14b8a6" },
    { name: "Completed", group: "completed", color: "#22c55e" },
  ],
  "Feature Requests": [
    { name: "Backlog", group: "backlog", color: "#9aa0ac" },
    { name: "To Be Discussed", group: "unstarted", color: "#3b82f6" },
    { name: "Low Impact", group: "unstarted", color: "#8b8fa3" },
    { name: "High Impact", group: "started", color: "#f59e0b" },
    { name: "Done", group: "completed", color: "#22c55e" },
    { name: "Out of Scope", group: "cancelled", color: "#ef4444" },
  ],
  Bugs: [
    { name: "Reported", group: "backlog", color: "#9aa0ac" },
    { name: "Confirmed", group: "unstarted", color: "#ef4444" },
    { name: "Fixing", group: "started", color: "#f59e0b" },
    { name: "In Review", group: "started", color: "#a855f7" },
    { name: "Fixed", group: "completed", color: "#22c55e" },
    { name: "Won't Fix", group: "cancelled", color: "#6b7280" },
  ],
  Marketing: [
    { name: "Ideas", group: "backlog", color: "#9aa0ac" },
    { name: "Planned", group: "unstarted", color: "#3b82f6" },
    { name: "In Progress", group: "started", color: "#f59e0b" },
    { name: "In Review", group: "started", color: "#a855f7" },
    { name: "Published", group: "completed", color: "#22c55e" },
  ],
};

/** The workflow a state belongs to; states made before workflows existed are in "Default". */
export const workflowOf = (state: { workflow?: string }) => state.workflow || "Default";

/** A project's workflows in the order their first state was made. */
export const workflowNames = (states: { workflow?: string }[]) => [...new Set(states.map(workflowOf))];

/** The templates a project can still add: one whose name is already a workflow there is skipped. */
export const templatesToAdd = (states: { workflow?: string }[]) => {
  const have = new Set(workflowNames(states).map((name) => name.toLowerCase()));
  return Object.keys(WORKFLOW_TEMPLATES).filter((name) => !have.has(name.toLowerCase()));
};

/**
 * The states a project's board shows: those of the chosen workflow, or, if none is chosen (or it is
 * gone), of the workflow holding the default state, where new work items land.
 */
export const boardStates = <T extends { workflow?: string; default?: boolean }>(states: T[], chosen?: string) => {
  const names = workflowNames(states);
  const fallback = workflowOf(states.find((state) => state.default) ?? states[0] ?? {});
  const workflow = chosen && names.includes(chosen) ? chosen : fallback;
  return states.filter((state) => workflowOf(state) === workflow);
};
