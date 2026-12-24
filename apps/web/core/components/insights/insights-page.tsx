/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState, type ReactNode } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { STATE_GROUPS } from "@plane/constants";
import { Button } from "@plane/propel/button";
import { AreaChart } from "@plane/propel/charts/area-chart";
import { BarChart } from "@plane/propel/charts/bar-chart";
import { PriorityIcon, StateGroupIcon } from "@plane/propel/icons";
import type { TIssuePriorities, TStateGroups } from "@plane/types";
import { Loader } from "@plane/ui";
import { cn } from "@plane/utils";
import { StatTile } from "@/components/common/stat-tile";
import { planningButton } from "@/components/planning/styles";
import { getJson } from "@/components/reviews/review-marks";
import { useProject } from "@/hooks/store/use-project";
import { agileService } from "@/services/agile.service";
import { bar, BarList, CHART, CHART_HEIGHT, CHART_MARGIN, CHART_TICKS, ChartCard, shortDay } from "./chart-kit";
import { CustomizeCharts } from "./chart-picker";
import { days, FLOW_GROUPS, insightsCsvRows, TOP_DOWN, type TInsights } from "./insights-charts";
import { LeadTimeDistributionCard, LeadTimeScatterCard } from "./lead-time-cards";
import { REPORT_CHARTS, useReportCharts, type TReportChart } from "./report-charts";
import { BurndownCard, BurnupCard, ForecastCard, GanttCard, PointsVelocityCard } from "./sprint-cards";

type TCount = { key: string; count: number };

const LABEL: Record<string, string> = {
  backlog: "Backlog",
  unstarted: "To do",
  started: "In progress",
  completed: "Done",
  cancelled: "Cancelled",
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "No priority",
};

const csvCell = (value: unknown) => `"${String(value).replaceAll('"', '""')}"`;

/** Open work counted one way: a named bar each, longest list first eight. */
function Breakdown({
  title,
  note,
  rows,
  icon,
}: {
  title: string;
  note: string;
  rows: TCount[];
  icon?: (key: string) => ReactNode;
}) {
  return (
    <ChartCard title={title} note={note} empty={rows.length === 0 ? "Nothing open." : undefined}>
      <BarList
        rows={rows.slice(0, 8).map(({ key, count }) => ({
          key,
          label: LABEL[key] ?? key,
          icon: icon?.(key),
          value: count,
          text: String(count),
        }))}
      />
    </ChartCard>
  );
}

const FLOW_AREAS = FLOW_GROUPS.map((group) => ({
  key: group,
  label: LABEL[group]!,
  stackId: "flow",
  fill: STATE_GROUPS[group].color,
  fillOpacity: 0.85,
  strokeColor: "var(--bg-layer-2)",
  strokeOpacity: 1,
  showDot: false,
  smoothCurves: false,
}));

/** Work items in each state group, day by day, as stacked areas. */
function CumulativeFlow({ flow }: { flow: TInsights["flow"] }) {
  const isEmpty = flow.every((day) => FLOW_GROUPS.every((group) => day[group] === 0));
  return (
    <ChartCard
      title="Cumulative flow"
      note={`Work items in each state, last ${flow.length} days`}
      legend={TOP_DOWN.filter((group) => flow.some((day) => day[group] > 0)).map((group) => ({
        label: LABEL[group]!,
        color: STATE_GROUPS[group].color,
      }))}
      empty={isEmpty ? `No work items in the last ${flow.length} days.` : undefined}
      table={{
        head: ["Day", ...TOP_DOWN.map((group) => LABEL[group]!)],
        rows: flow.map((day) => [shortDay(day.date), ...TOP_DOWN.map((group) => day[group])]),
      }}
    >
      <AreaChart
        className={CHART_HEIGHT}
        margin={CHART_MARGIN}
        tickCount={CHART_TICKS}
        data={flow.map((day) => ({ ...day, label: shortDay(day.date) }))}
        areas={FLOW_AREAS}
        xAxis={{ key: "label" }}
        yAxis={{ key: "completed" }}
      />
    </ChartCard>
  );
}

/** Average days in each in-progress state, with the median beside it. */
function TimeInState({ rows }: { rows: TInsights["time_in_state"] }) {
  return (
    <ChartCard
      title="Time in state"
      note="Average days in each in-progress state, last 12 weeks"
      empty={rows.length === 0 ? "Nothing left an in-progress state." : undefined}
      table={{
        head: ["State", "Average", "Median", "Stays"],
        rows: rows.map((row) => [row.state, days(row.average), days(row.median), row.stays]),
      }}
    >
      <BarList
        rows={rows.map((row) => ({
          key: row.state,
          label: row.state,
          value: row.average,
          text: days(row.average),
          title: `${row.state}: average ${days(row.average)}, median ${days(row.median)}, ${row.stays} stays`,
        }))}
      />
    </ChartCard>
  );
}

const WEEK_BARS = [bar("created", "Created", CHART.main), bar("completed", "Completed", CHART.done)];

/** Work created and completed in each week. */
function CreatedCompleted({ weeks }: { weeks: TInsights["weeks"] }) {
  const total = (key: "created" | "completed") => weeks.reduce((sum, week) => sum + week[key], 0);
  return (
    <ChartCard
      title="Created and completed"
      note={`Each week, last ${weeks.length} weeks`}
      facts={[
        ["Created", total("created"), CHART.main],
        ["Completed", total("completed"), CHART.done],
      ]}
      empty={
        total("created") + total("completed") === 0
          ? `Nothing was created or completed in the last ${weeks.length} weeks.`
          : undefined
      }
      table={{
        head: ["Week of", "Created", "Completed"],
        rows: weeks.map((week) => [shortDay(week.start), week.created, week.completed]),
      }}
    >
      <BarChart
        className={CHART_HEIGHT}
        margin={CHART_MARGIN}
        tickCount={CHART_TICKS}
        barSize={12}
        data={weeks.map((week) => ({ ...week, label: shortDay(week.start) }))}
        bars={WEEK_BARS}
        xAxis={{ key: "label" }}
        yAxis={{ key: "created" }}
      />
    </ChartCard>
  );
}

/** Work items done in each cycle, for projects without sprint points. */
function CycleVelocity({ cycles }: { cycles: TInsights["cycles"] }) {
  return (
    <ChartCard
      title="Velocity"
      note="Work items done in each cycle"
      empty={cycles.length === 0 ? "No cycles have started yet." : undefined}
    >
      <BarList
        color={CHART.done}
        rows={cycles.map((cycle) => ({
          key: `${cycle.name}-${cycle.start_date}`,
          label: cycle.name,
          value: cycle.completed,
          of: cycle.scope,
          text: `${cycle.completed} of ${cycle.scope}`,
          title: `${cycle.name}: ${cycle.completed} of ${cycle.scope} done`,
        }))}
      />
    </ChartCard>
  );
}

const SPRINT_CHARTS: TReportChart[] = ["burndown", "burnup", "velocity", "forecast"];
/** These have nothing to show without one project's sprint points. */
const NEEDS_POINTS = new Set<TReportChart>(["burndown", "burnup", "forecast"]);

const stateIcon = (key: string) =>
  key in STATE_GROUPS && <StateGroupIcon stateGroup={key as TStateGroups} className="shrink-0" />;
const priorityIcon = (key: string) => <PriorityIcon priority={key as TIssuePriorities} className="size-3.5 shrink-0" />;

/**
 * Reports: how fast work moves, what is open, and how sprints are going, as in Shortcut's Reports.
 * Which charts show, and in what order, is a per-browser choice (report-charts.ts). Opened from a
 * project, the project is fixed; from the workspace sidebar, it can be any one project or all of
 * them. Burndown, burnup, points velocity and forecast need one project with agile planning on.
 */
export const InsightsPage = observer(function InsightsPage({
  workspaceSlug,
  projectId,
}: {
  workspaceSlug: string;
  projectId?: string;
}) {
  const { joinedProjectIds, getProjectById } = useProject();
  const [chosenProject, setChosenProject] = useState("");
  const [sprint, setSprint] = useState("project");
  const shown = useReportCharts();
  const project = projectId ?? chosenProject;
  const url = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/insights${project ? `?project=${project}` : ""}`;
  const data = useSWR(["insights", url], () => getJson<TInsights>(url));
  const insights = data.data;
  const agile = useSWR(
    project && SPRINT_CHARTS.some((chart) => shown.includes(chart))
      ? ["agile-report", workspaceSlug, project, sprint]
      : null,
    () => agileService.reports(workspaceSlug, project, sprint)
  );

  const download = () => {
    if (!insights) return;
    const rows = insightsCsvRows(insights);
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "reports.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const doneIn = (weeks: TInsights["weeks"]) => weeks.reduce((sum, week) => sum + week.completed, 0);

  const cards: Partial<Record<TReportChart, ReactNode>> | undefined = insights && {
    created_completed: <CreatedCompleted weeks={insights.weeks} />,
    // Points per sprint for one agile project; otherwise work items per cycle.
    velocity: agile.data ? <PointsVelocityCard report={agile.data} /> : <CycleVelocity cycles={insights.cycles} />,
    burndown: agile.data && (
      <BurndownCard
        workspaceSlug={workspaceSlug}
        projectId={project}
        report={agile.data}
        sprintId={sprint}
        onRecorded={() => agile.mutate()}
      />
    ),
    burnup: agile.data && <BurnupCard report={agile.data} sprintId={sprint} />,
    cumulative_flow: <CumulativeFlow flow={insights.flow} />,
    lead_time_scatter: <LeadTimeScatterCard insights={insights} />,
    lead_time_distribution: <LeadTimeDistributionCard insights={insights} />,
    gantt: <GanttCard cycles={insights.cycles} />,
    forecast: agile.data && <ForecastCard report={agile.data} />,
    open_by_state: (
      <Breakdown
        title="Open by state"
        note="Work not done or cancelled"
        rows={insights.open.by_state}
        icon={stateIcon}
      />
    ),
    open_by_priority: (
      <Breakdown
        title="Open by priority"
        note="Work not done or cancelled"
        rows={insights.open.by_priority}
        icon={priorityIcon}
      />
    ),
    open_by_assignee: (
      <Breakdown title="Open by assignee" note="Work not done or cancelled" rows={insights.open.by_assignee} />
    ),
    time_in_state: <TimeInState rows={insights.time_in_state} />,
  };
  const ready = cards ? shown.filter((chart) => cards[chart]) : [];
  // One line for all of them, instead of an empty card each.
  const waiting = shown.filter((chart) => NEEDS_POINTS.has(chart) && !ready.includes(chart));
  const waitingNames = REPORT_CHARTS.filter((chart) => waiting.includes(chart.key))
    .map((chart) => chart.label)
    .join(", ");

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center gap-3 px-5 pt-4 pb-4">
        {/* Inside a project the agile screen already shows the "Reports" title. */}
        {!projectId && <h1 className="mr-2 text-20 font-semibold">Reports</h1>}
        <div className="flex flex-1 flex-wrap items-center gap-2 max-md:contents">
          {!projectId && (
            <label>
              <select
                value={chosenProject}
                onChange={(event) => {
                  setChosenProject(event.target.value);
                  setSprint("project");
                }}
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
            </label>
          )}
          {agile.data && agile.data.velocity.length > 0 && (
            <label>
              <select
                value={sprint}
                onChange={(event) => setSprint(event.target.value)}
                aria-label="Sprint"
                className={`${planningButton} font-normal max-w-48 min-w-0 truncate`}
              >
                <option value="project">All sprints</option>
                {agile.data.velocity.map((cycle) => (
                  <option key={cycle.id} value={cycle.id}>
                    {cycle.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="ml-auto flex items-center gap-2 max-md:ml-0 max-md:basis-full">
            <CustomizeCharts />
            <Button variant="secondary" size="lg" onClick={download} disabled={!insights}>
              Download CSV
            </Button>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-auto px-5 pb-5">
        {data.error && !insights ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="text-14 text-secondary">Reports could not be loaded. Check your connection.</p>
            <button type="button" className={cn(planningButton, "mt-4")} onClick={() => void data.mutate()}>
              Try again
            </button>
          </div>
        ) : !insights || !cards ? (
          <Loader className="grid gap-4 lg:grid-cols-2">
            <Loader.Item height="340px" />
            <Loader.Item height="340px" />
          </Loader>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              <StatTile
                title="Completed"
                value={doneIn(insights.weeks.slice(-4))}
                note={`last 4 weeks, after ${doneIn(insights.weeks.slice(-8, -4))} in the 4 before`}
              />
              <StatTile
                title="Median cycle time"
                value={days(insights.cycle_time.median)}
                note={
                  insights.cycle_time.items
                    ? `from started to done; 85% within ${days(insights.cycle_time.p85)}`
                    : "nothing finished in 90 days"
                }
              />
              <StatTile
                title="Median lead time"
                value={days(insights.lead_time.median)}
                note={
                  insights.lead_time.items
                    ? `from created to done; 85% within ${days(insights.lead_time.p85)}`
                    : "nothing finished in 90 days"
                }
              />
              <StatTile title="Open" value={String(insights.open.total)} note="not done or cancelled" />
              <StatTile title="Stale" value={String(insights.open.stale)} note="open, untouched for 30+ days" />
            </div>
            {shown.length === 0 && (
              <p className="rounded-xl border border-subtle p-8 text-center text-13 text-secondary">
                No charts here yet. Use Customize above to choose some.
              </p>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              {ready.map((chart, index) => (
                <div
                  key={chart}
                  // The last one of an odd number takes the whole row.
                  className={cn("min-w-0", index === ready.length - 1 && index % 2 === 0 && "lg:col-span-2")}
                >
                  {cards[chart]}
                </div>
              ))}
            </div>
            {waiting.length > 0 && !agile.isLoading && (
              <p className="px-1 text-13 text-tertiary">
                {project
                  ? `Switch on Agile planning for this project (Project settings › Features) to see: ${waitingNames}.`
                  : `Choose one project above to see: ${waitingNames}.`}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
