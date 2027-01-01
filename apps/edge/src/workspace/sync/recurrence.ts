// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Server-side due-rule queries and fallback state resolution for recurring work items.

import { computeNextRunAt, parseRecurrenceText, type TRecurrenceFrequency, type TSqlLike } from "@incursion/edge-sync";
import { rowOf } from "./model";

export { computeNextRunAt, parseRecurrenceText };

export type TDueRecurringRule = {
  id: string;
  project_id: string;
  name: string;
  description_html: string;
  priority: string;
  state_id: string | null;
  assignee_ids: string;
  label_ids: string;
  frequency: TRecurrenceFrequency;
  interval: number;
  day_of_week: number | null;
  day_of_month: number | null;
  next_run_at: number;
  created_by: string;
};

export const nextRecurringDueMs = (sql: TSqlLike): number | null => {
  const row = sql.exec("SELECT min(next_run_at) AS m FROM recurring_work_items WHERE enabled = 1").toArray()[0] as
    | { m: number | null }
    | undefined;
  return row && typeof row.m === "number" && row.m > 0 ? row.m * 1000 : null;
};

export const dueRecurringRules = (sql: TSqlLike, nowSeconds: number): TDueRecurringRule[] =>
  sql
    .exec(
      "SELECT * FROM recurring_work_items WHERE enabled = 1 AND next_run_at <= ? ORDER BY next_run_at LIMIT 50",
      nowSeconds
    )
    .toArray() as unknown as TDueRecurringRule[];

/** Picks an enabled rule's fallback state_id if its configured state was deleted. */
export const resolveRecurringStateId = (sql: TSqlLike, rule: TDueRecurringRule): string | null => {
  const project = rowOf(sql, "project", rule.project_id);
  if (!project || project.archived_at !== null) return null;
  if (rule.state_id && rowOf(sql, "state", rule.state_id)?.project_id === rule.project_id) {
    return rule.state_id;
  }
  const fallback = sql
    .exec(
      "SELECT id FROM states WHERE project_id = ? AND is_triage = 0 ORDER BY is_default DESC, sort_order ASC LIMIT 1",
      rule.project_id
    )
    .toArray()[0] as { id: string } | undefined;
  return fallback?.id ? String(fallback.id) : null;
};
