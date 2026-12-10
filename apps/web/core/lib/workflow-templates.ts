// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { TStateGroups } from "@plane/types";

type TTemplateState = { name: string; group: TStateGroups; color: string };

/** The states of an engineering team's workflow, in board order, as Shortcut sets them up. */
export const ENGINEERING_WORKFLOW: TTemplateState[] = [
  { name: "Backlog", group: "backlog", color: "#9aa0ac" },
  { name: "Unscheduled", group: "unstarted", color: "#8b8fa3" },
  { name: "Ready for Development", group: "unstarted", color: "#3b82f6" },
  { name: "In Development", group: "started", color: "#f59e0b" },
  { name: "Ready for Review", group: "started", color: "#a855f7" },
  { name: "Ready for Deploy", group: "started", color: "#14b8a6" },
  { name: "Completed", group: "completed", color: "#22c55e" },
];

/** The template states a project does not have yet, matched by name, so adding twice adds nothing. */
export const missingStates = (existing: { name: string }[], template = ENGINEERING_WORKFLOW) => {
  const have = new Set(existing.map((state) => state.name.trim().toLowerCase()));
  return template.filter((state) => !have.has(state.name.toLowerCase()));
};
