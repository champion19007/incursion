/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Insights page (insights-page.tsx): its data, the cumulative flow geometry and the CSV export.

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

/**
 * One closed SVG path per group in FLOW_GROUPS order, stacked in a width × height box (none without
 * days). A single day spans the whole width.
 */
export function stackedAreas(flow: TFlowDay[], width: number, height: number): string[] {
  if (flow.length === 0) return [];
  const max = Math.max(1, ...flow.map((day) => FLOW_GROUPS.reduce((sum, group) => sum + day[group], 0)));
  const points = flow.length === 1 ? [flow[0]!, flow[0]!] : flow;
  const x = (index: number) => Math.round((index / (points.length - 1)) * width * 100) / 100;
  const y = (value: number) => Math.round((height - (value / max) * height) * 100) / 100;
  const below = points.map(() => 0);
  return FLOW_GROUPS.map((group) => {
    const above = below.map((base, index) => base + points[index]![group]);
    const top = above.map((value, index) => `${x(index)},${y(value)}`);
    const bottom = below.map((_, index) => {
      const back = below.length - 1 - index;
      return `${x(back)},${y(below[back]!)}`;
    });
    below.splice(0, below.length, ...above);
    return `M${top.join("L")}L${bottom.join("L")}Z`;
  });
}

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
