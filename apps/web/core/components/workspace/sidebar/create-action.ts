// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// The sidebar's create button follows the page: on a cycle it adds a work item to that cycle, on the
// cycles list it makes a cycle, and so on. The work item modal already pre-fills the cycle or module
// from the address (issue-modal/modal.tsx); this only picks the label and which modal opens.

export type TCreateKind = "work_item" | "cycle" | "module" | "view" | "page" | "project";

type TParams = { projectId?: unknown; cycleId?: unknown; moduleId?: unknown; viewId?: unknown; pageId?: unknown };

export const createActionFor = (pathname: string, params: TParams): { kind: TCreateKind; label: string } => {
  const inProject = Boolean(params.projectId);
  const segment = (name: string) => new RegExp(`/${name}/?$`).test(pathname);
  if (params.cycleId) return { kind: "work_item", label: "New work item in cycle" };
  if (params.moduleId) return { kind: "work_item", label: "New work item in module" };
  if (inProject && segment("cycles")) return { kind: "cycle", label: "New cycle" };
  if (inProject && segment("modules")) return { kind: "module", label: "New module" };
  if (inProject && segment("views") && !params.viewId) return { kind: "view", label: "New view" };
  if (inProject && segment("pages") && !params.pageId) return { kind: "page", label: "New page" };
  if (!inProject && segment("projects")) return { kind: "project", label: "New project" };
  return { kind: "work_item", label: "New work item" };
};
