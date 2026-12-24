// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useMemo, useSyncExternalStore } from "react";
import {
  ChartArea,
  ChartColumn,
  ChartGantt,
  ChartNoAxesColumn,
  ChartScatter,
  CircleDashed,
  Gauge,
  SignalHigh,
  Telescope,
  Timer,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";

/** Every chart the Reports page can show, in its usual order. `on`: shown until someone changes it. */
export const REPORT_CHARTS = [
  {
    key: "created_completed",
    label: "Created and completed",
    hint: "Work added against work finished, each week",
    icon: ChartColumn,
    on: true,
  },
  { key: "velocity", label: "Velocity", hint: "What each sprint planned and finished", icon: Gauge, on: true },
  { key: "burndown", label: "Burndown", hint: "Points left in a sprint, day by day", icon: TrendingDown, on: true },
  { key: "burnup", label: "Burnup", hint: "Points done, and how the scope grew", icon: TrendingUp, on: false },
  {
    key: "cumulative_flow",
    label: "Cumulative flow",
    hint: "Where work piles up, day by day",
    icon: ChartArea,
    on: true,
  },
  { key: "gantt", label: "Gantt chart (sprints)", hint: "Sprints across the calendar", icon: ChartGantt, on: true },
  {
    key: "lead_time_scatter",
    label: "Lead time scatter",
    hint: "How long each finished item took",
    icon: ChartScatter,
    on: false,
  },
  {
    key: "lead_time_distribution",
    label: "Lead time distribution",
    hint: "How many items took days, and how many weeks",
    icon: ChartNoAxesColumn,
    on: false,
  },
  { key: "forecast", label: "Forecast", hint: "Sprints left at the current pace", icon: Telescope, on: false },
  { key: "open_by_state", label: "Open by state", hint: "Open work in each state", icon: CircleDashed, on: false },
  {
    key: "open_by_priority",
    label: "Open by priority",
    hint: "Open work by how urgent it is",
    icon: SignalHigh,
    on: false,
  },
  { key: "open_by_assignee", label: "Open by assignee", hint: "Who has how much open work", icon: Users, on: false },
  {
    key: "time_in_state",
    label: "Time in state",
    hint: "Which in-progress step takes longest",
    icon: Timer,
    on: false,
  },
] as const;

export type TReportChart = (typeof REPORT_CHARTS)[number]["key"];

const KNOWN = new Set<string>(REPORT_CHARTS.map((chart) => chart.key));
const KEY = "qq-report-charts";

/** The charts that are on, in the order they were put (null: nothing saved yet, so the usual ones). */
export function chartsOn(saved: string | null): TReportChart[] {
  if (saved === null) return REPORT_CHARTS.filter((chart) => chart.on).map((chart) => chart.key);
  return [...new Set(saved.split(","))].filter((key): key is TReportChart => KNOWN.has(key));
}

// Kept per browser, like the keyboard-shortcut setting (power-k/core/shortcut-mode.ts).
const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Shows these charts in this order; null goes back to the usual ones. */
export function saveReportCharts(charts: TReportChart[] | null) {
  try {
    if (charts) localStorage.setItem(KEY, charts.join(","));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage refused (private window): nothing to keep, so the chart list stays as it was.
  }
  listeners.forEach((listener) => listener());
}

/** The charts that are on, updating everywhere when they change. */
export function useReportCharts() {
  const saved = useSyncExternalStore(subscribe, read, () => null);
  return useMemo(() => chartsOn(saved), [saved]);
}
