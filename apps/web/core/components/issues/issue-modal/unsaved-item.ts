// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What was typed into the new work item form, kept in this tab so a reload does not lose it.

import type { TIssue } from "@incursion/types";

const keyOf = (workspaceSlug: string) => `unsaved-item:${workspaceSlug}`;

export const readUnsavedItem = (workspaceSlug: string): Partial<TIssue> | null => {
  try {
    return JSON.parse(sessionStorage.getItem(keyOf(workspaceSlug)) ?? "null") as Partial<TIssue> | null;
  } catch {
    return null;
  }
};

/** Keeps the form's values, or forgets them (null) once they are saved, discarded or cleared. */
export const keepUnsavedItem = (workspaceSlug: string, values: Partial<TIssue> | null) => {
  try {
    if (values) sessionStorage.setItem(keyOf(workspaceSlug), JSON.stringify(values));
    else sessionStorage.removeItem(keyOf(workspaceSlug));
  } catch {
    // Storage is full or switched off: the form works as before, without the copy.
  }
};
