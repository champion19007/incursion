// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { IIssueDisplayProperties, TIssue } from "@plane/types";

const hasIds = (value: unknown) => Array.isArray(value) && value.length > 0;

/**
 * The display properties a row or card actually shows: a chosen property is drawn only when the
 * work item has a value for it, so empty icons don't crowd the row. State and assignee always show
 * (the assignee as a "nobody" placeholder), so a person can still set them from the row.
 */
export const shownProperties = (
  chosen: IIssueDisplayProperties,
  // Partial: drafts leave some of these undefined rather than null.
  issue: Pick<
    Partial<TIssue>,
    "priority" | "start_date" | "target_date" | "module_ids" | "cycle_id" | "estimate_point" | "label_ids"
  >
): IIssueDisplayProperties => ({
  ...chosen,
  priority: Boolean(chosen.priority && issue.priority && issue.priority !== "none"),
  start_date: Boolean(chosen.start_date && issue.start_date),
  due_date: Boolean(chosen.due_date && issue.target_date),
  modules: Boolean(chosen.modules && hasIds(issue.module_ids)),
  cycle: Boolean(chosen.cycle && issue.cycle_id),
  estimate: Boolean(chosen.estimate && issue.estimate_point),
  labels: Boolean(chosen.labels && hasIds(issue.label_ids)),
});
