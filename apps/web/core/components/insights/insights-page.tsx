/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { planningButton } from "@/components/planning/styles";
import { AppSidebarToggleButton } from "@/components/sidebar/sidebar-toggle-button";
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { useProject } from "@/hooks/store/use-project";

type TCount = { key: string; count: number };
type TInsights = {
  weeks: { start: string; created: number; completed: number }[];
  cycle_time: { median: number | null; p85: number | null; items: number };
  lead_time: { median: number | null; p85: number | null; items: number };
  open: { total: number; by_state: TCount[]; by_priority: TCount[]; by_assignee: TCount[]; stale: number };
  cycles: { name: string; start_date: string | null; end_date: string | null; scope: number; completed: number }[];
  completed_items: { key: string; name: string; created_at: number; completed_at: number; lead_days: number }[];
};

const LABEL: Record<string, string> = {
  backlog: "Backlog",
  unstarted: "To do",
  started: "In progress",
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "No priority",
};

const days = (value: number | null) => (value === null ? "–" : `${value} d`);
/** "2026-09-07" as "Sep 7". */
const weekLabel = (start: string) =>
  new Date(`${start}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const csvCell = (value: unknown) => `"${String(value).replaceAll('"', '""')}"`;

/** One headline number. */
function Tile({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-subtle p-4">
      <span className="text-12 text-secondary">{title}</span>
      <span className="text-20 font-semibold text-primary">{value}</span>
      <span className="text-11 text-tertiary">{note}</span>
    </div>
  );
}

/** One series as labelled horizontal bars (no legend needed: the heading names it). */
function Breakdown({ title, rows }: { title: string; rows: TCount[] }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <section className="flex flex-col gap-2 rounded-md border border-subtle p-4">
      <h3 className="text-13 font-medium">{title}</h3>
      {rows.length === 0 && <p className="text-12 text-secondary">Nothing open.</p>}
      <ul className="flex flex-col gap-1.5">
        {rows.slice(0, 8).map((row) => (
          <li
            key={row.key}
            className="flex items-center gap-2 text-12"
            title={`${LABEL[row.key] ?? row.key}: ${row.count}`}
          >
            <span className="w-28 shrink-0 truncate text-secondary">{LABEL[row.key] ?? row.key}</span>
            <span className="h-2.5 flex-1 overflow-hidden rounded-r-sm">
              <span
                className="block h-full rounded-r-sm bg-accent-primary"
                style={{ width: `${(row.count / max) * 100}%` }}
              />
            </span>
            <span className="w-8 text-right text-primary">{row.count}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Workspace > Insights: how fast work moves, what is open, and how cycles went (as in Linear's Insights). */
export const InsightsPage = observer(function InsightsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { joinedProjectIds, getProjectById } = useProject();
  const { sidebarCollapsed } = useAppTheme();
  const [project, setProject] = useState("");
  const [asTable, setAsTable] = useState(false);
  const url = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/insights${project ? `?project=${project}` : ""}`;
  const data = useSWR(["insights", url], async () => {
    const response = await fetch(url, { credentials: "same-origin" });
    return (await response.json()) as TInsights;
  });
  const insights = data.data;

  const download = () => {
    if (!insights) return;
    const rows = [
      ["Work item", "Title", "Created", "Completed", "Lead time (days)"],
      ...insights.completed_items.map((item) => [
        item.key,
        item.name,
        new Date(item.created_at * 1000).toISOString().slice(0, 10),
        new Date(item.completed_at * 1000).toISOString().slice(0, 10),
        item.lead_days,
      ]),
    ];
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "completed-work.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const weekMax = Math.max(1, ...(insights?.weeks ?? []).flatMap((week) => [week.created, week.completed]));
  const throughput = (insights?.weeks ?? []).slice(-4).reduce((sum, week) => sum + week.completed, 0);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <header className="flex h-header shrink-0 items-center gap-3 border-b border-subtle px-4">
        {sidebarCollapsed && (
          <div className="-ml-2 shrink-0 [&>button]:size-11 md:[&>button]:size-6">
            <AppSidebarToggleButton />
          </div>
        )}
        <h1 className="text-14 font-medium">Insights</h1>
        <select
          value={project}
          onChange={(event) => setProject(event.target.value)}
          aria-label="Project"
          className={`${planningButton} font-normal max-w-48 min-w-0 truncate`}
        >
          <option value="">All my projects</option>
          {(joinedProjectIds ?? []).map((id) => (
            <option key={id} value={id}>
              {getProjectById(id)?.name ?? id}
            </option>
          ))}
        </select>
        <div className="ml-auto">
          <Button variant="secondary" size="sm" onClick={download} disabled={!insights?.completed_items.length}>
            Download CSV
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-4">
        {!insights ? (
          <p className="text-13 text-secondary">Loading…</p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Tile title="Completed, last 4 weeks" value={String(throughput)} note="work items" />
              <Tile
                title="Cycle time (median)"
                value={days(insights.cycle_time.median)}
                note={
                  insights.cycle_time.items
                    ? `started → done · 85% within ${days(insights.cycle_time.p85)}`
                    : "nothing finished in 90 days"
                }
              />
              <Tile
                title="Lead time (median)"
                value={days(insights.lead_time.median)}
                note={
                  insights.lead_time.items
                    ? `created → done · 85% within ${days(insights.lead_time.p85)}`
                    : "nothing finished in 90 days"
                }
              />
              <Tile title="Open" value={String(insights.open.total)} note="not done or cancelled" />
              <Tile title="Stale" value={String(insights.open.stale)} note="open, untouched for 30+ days" />
            </div>

            <section className="flex flex-col gap-3 rounded-md border border-subtle p-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <h3 className="text-13 font-medium">Created and completed, by week</h3>
                <span className="flex items-center gap-1.5 text-12 text-secondary">
                  <span className="size-2.5 rounded-sm bg-layer-3" aria-hidden="true" /> Created
                </span>
                <span className="flex items-center gap-1.5 text-12 text-secondary">
                  <span className="size-2.5 rounded-sm bg-accent-primary" aria-hidden="true" /> Completed
                </span>
                <button
                  type="button"
                  className="ml-auto text-12 text-accent-primary"
                  onClick={() => setAsTable(!asTable)}
                >
                  {asTable ? "Show chart" : "Show table"}
                </button>
              </div>
              {!asTable && insights.weeks.every((week) => week.created + week.completed === 0) ? (
                <p className="py-6 text-center text-12 text-secondary">
                  Nothing was created or completed in the last {insights.weeks.length} weeks.
                </p>
              ) : asTable ? (
                <table className="text-left text-12">
                  <thead className="text-secondary">
                    <tr>
                      <th className="font-normal py-1 pr-4">Week of</th>
                      <th className="font-normal py-1 pr-4">Created</th>
                      <th className="font-normal py-1">Completed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {insights.weeks.map((week) => (
                      <tr key={week.start}>
                        <td className="py-0.5 pr-4">{weekLabel(week.start)}</td>
                        <td className="py-0.5 pr-4">{week.created}</td>
                        <td className="py-0.5">{week.completed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="flex h-40 items-end gap-3 border-b border-subtle">
                  {insights.weeks.map((week) => (
                    <div key={week.start} className="flex h-full flex-1 flex-col justify-end">
                      <div className="flex h-full items-end justify-center gap-0.5">
                        <span
                          className="w-2.5 rounded-t-sm bg-layer-3"
                          style={{ height: `${(week.created / weekMax) * 100}%` }}
                          title={`Week of ${week.start}: ${week.created} created`}
                        />
                        <span
                          className="w-2.5 rounded-t-sm bg-accent-primary"
                          style={{ height: `${(week.completed / weekMax) * 100}%` }}
                          title={`Week of ${week.start}: ${week.completed} completed`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {!asTable && insights.weeks.some((week) => week.created + week.completed > 0) && (
                <div className="flex gap-3 text-11 text-tertiary">
                  {insights.weeks.map((week, index) => (
                    <span key={week.start} className="flex-1 overflow-visible text-center whitespace-nowrap">
                      {index % 3 === 0 ? weekLabel(week.start) : ""}
                    </span>
                  ))}
                </div>
              )}
            </section>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <Breakdown title="Open by state" rows={insights.open.by_state} />
              <Breakdown title="Open by priority" rows={insights.open.by_priority} />
              <Breakdown title="Open by assignee" rows={insights.open.by_assignee} />
            </div>

            <section className="flex flex-col gap-2 rounded-md border border-subtle p-4">
              <h3 className="text-13 font-medium">Cycle velocity</h3>
              {insights.cycles.length === 0 && <p className="text-12 text-secondary">No cycles have started yet.</p>}
              <ul className="flex flex-col gap-1.5">
                {insights.cycles.map((cycle) => (
                  <li
                    key={`${cycle.name}-${cycle.start_date}`}
                    className="flex items-center gap-2 text-12"
                    title={`${cycle.name}: ${cycle.completed} of ${cycle.scope} done`}
                  >
                    <span className="w-28 shrink-0 truncate text-secondary sm:w-40">{cycle.name}</span>
                    <span className="h-2.5 flex-1 overflow-hidden rounded-sm bg-layer-3">
                      <span
                        className="block h-full bg-accent-primary"
                        style={{ width: `${cycle.scope ? (cycle.completed / cycle.scope) * 100 : 0}%` }}
                      />
                    </span>
                    <span className="w-20 text-right text-primary">
                      {cycle.completed} of {cycle.scope}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </div>
    </div>
  );
});
