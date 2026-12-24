/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Insights page (insights-page.tsx): its data, the Gantt layout, lead-time ranges and the CSV export.

type TCount = { key: string; count: number };
export type TFlowDay = {
  date: string;
  backlog: number;
  unstarted: number;
  started: number;
  completed: number;
  cancelled: number;
};
export type TInsights = {
  weeks: { start: string; created: number; completed: number }[];
  cycle_time: { median: number | null; p85: number | null; items: number };
  lead_time: { median: number | null; p85: number | null; items: number };
  open: { total: number; by_state: TCount[]; by_priority: TCount[]; by_assignee: TCount[]; stale: number };
  cycles: { name: string; start_date: string | null; end_date: string | null; scope: number; completed: number }[];
  flow: TFlowDay[];
  time_in_state: { state: string; average: number; median: number; stays: number }[];
  completed_items: { key: string; name: string; created_at: number; completed_at: number; lead_days: number }[];
};

/** Cumulative flow layers, bottom first: finished work at the base, the backlog on top. */
export const FLOW_GROUPS = ["completed", "cancelled", "started", "unstarted", "backlog"] as const;
/** The same groups read from the top, for the legend and the table. */
export const TOP_DOWN = ["backlog", "unstarted", "started", "cancelled", "completed"] as const;

/** A length in days as text: "–" when unknown, and never "0 d" for work finished the same day. */
export const days = (value: number | null | undefined) =>
  value === null || value === undefined ? "–" : value === 0 ? "< 1 d" : `${value} d`;

const date = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** The CSV export: completed work, cumulative flow and time in state, a blank row between them. */
export function insightsCsvRows(insights: TInsights): (string | number)[][] {
  return [
    ["Work item", "Title", "Created", "Completed", "Lead time (days)"],
    ...insights.completed_items.map((item) => [
      item.key,
      item.name,
      date(item.created_at),
      date(item.completed_at),
      item.lead_days,
    ]),
    [],
    ["Day", "Backlog", "To do", "In progress", "Done", "Cancelled"],
    ...insights.flow.map((day) => [day.date, day.backlog, day.unstarted, day.started, day.completed, day.cancelled]),
    [],
    ["State", "Average days", "Median days", "Stays"],
    ...insights.time_in_state.map((row) => [row.state, row.average, row.median, row.stays]),
  ];
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/**
 * Gantt rows for cycles that have both dates, earliest first: where each bar starts and how wide it
 * is (percent of the whole span, end day included), how much of it is done, and where today falls
 * (null outside the span). Null when no cycle has dates.
 */
export function ganttRows(cycles: TInsights["cycles"], today: string) {
  const dated = cycles
    .filter((cycle) => cycle.start_date && cycle.end_date)
    .map((cycle) => ({ cycle, start: dayNumber(cycle.start_date!), end: dayNumber(cycle.end_date!) + 1 }));
  // A fresh array from map, so sorting in place is fine (no toSorted in web code).
  // oxlint-disable-next-line unicorn/no-array-sort
  dated.sort((a, b) => a.start - b.start);
  if (dated.length === 0) return null;
  const from = Math.min(...dated.map((cycle) => cycle.start));
  const last = dated.reduce((latest, cycle) => (cycle.end > latest.end ? cycle : latest));
  const percent = (value: number) => ((value - from) / (last.end - from)) * 100;
  const now = dayNumber(today);
  return {
    from: dated[0]!.cycle.start_date!,
    to: last.cycle.end_date!,
    today: now >= from && now < last.end ? percent(now) : null,
    rows: dated.map(({ cycle, start, end }) => ({
      name: cycle.name,
      start_date: cycle.start_date!,
      end_date: cycle.end_date!,
      scope: cycle.scope,
      completed: cycle.completed,
      left: percent(start),
      width: percent(end) - percent(start),
      done: cycle.scope ? (cycle.completed / cycle.scope) * 100 : 0,
    })),
  };
}

/** Lead-time ranges for the distribution chart, in days: each holds values above the previous max, up to its own. */
export const LEAD_BUCKETS = [
  { label: "Under 1 d", max: 1 },
  { label: "1–2 d", max: 2 },
  { label: "2–5 d", max: 5 },
  { label: "5–10 d", max: 10 },
  { label: "10–20 d", max: 20 },
  { label: "20–30 d", max: 30 },
  { label: "Over 30 d", max: Infinity },
] as const;

/** How many finished items fall in each lead-time range (under a day counts below 1). */
export function leadTimeBuckets(items: TInsights["completed_items"]) {
  const counts = LEAD_BUCKETS.map((bucket) => ({ label: bucket.label, count: 0 }));
  for (const item of items) {
    const index = item.lead_days < 1 ? 0 : LEAD_BUCKETS.findIndex((bucket, i) => i > 0 && item.lead_days <= bucket.max);
    counts[index]!.count += 1;
  }
  return counts;
}
