// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Reports cards that read sprint data: burndown, points velocity and forecast come from one
// project's agile report; the Gantt chart lays out cycles from the Reports data.
import { useMemo, useState } from "react";
import { useTranslation } from "@incursion/i18n";
import { BarChart } from "@incursion/propel/charts/bar-chart";
import { LineChart } from "@incursion/propel/charts/line-chart";
import { burnRows, sprintPace, type TBurnRow } from "@/components/agile/burndown";
import { planningError } from "@/components/planning/styles";
import { agileService, type AgileReport } from "@/services/agile.service";
import { bar, CHART, CHART_HEIGHT, CHART_MARGIN, CHART_TICKS, ChartCard, line, shortDay } from "./chart-kit";
import { ganttRows, type TInsights } from "./insights-charts";

const today = () => new Date().toISOString().slice(0, 10);

/** The chosen sprint, if any, and its days ready to draw. */
const useBurn = (report: AgileReport, sprintId: string) =>
  useMemo(() => {
    const sprint = report.velocity.find((cycle) => cycle.id === sprintId);
    // oxlint-disable-next-line no-map-spread
    const rows = burnRows(report.snapshots, sprint).map((row) => ({ ...row, label: shortDay(row.day) }));
    return { sprint, rows };
  }, [report, sprintId]);

const noPoints = (rows: TBurnRow[]) =>
  rows.some((row) => row.scope) ? undefined : "No work here has points yet. Estimate some work items to see this.";

const burnLines = {
  remaining: [line("remaining", "Remaining", CHART.main), line("ideal", "Ideal", CHART.quiet, true)],
  completed: [line("completed", "Completed", CHART.done), line("scope", "In scope", CHART.quiet, true)],
};

function BurnChart({ rows, lines }: { rows: (TBurnRow & { label: string })[]; lines: keyof typeof burnLines }) {
  // One snapshot has no line yet, so it shows as a dot.
  const alone = rows.filter((row) => row.remaining !== undefined).length === 1;
  return (
    <LineChart
      className={CHART_HEIGHT}
      margin={CHART_MARGIN}
      tickCount={CHART_TICKS}
      data={rows}
      lines={burnLines[lines].map((item) => (item.dashedLine ? item : { ...item, showDot: alone }))}
      xAxis={{ key: "label" }}
      yAxis={{ key: burnLines[lines][0]!.key }}
    />
  );
}

/** Remaining points per daily snapshot; with a sprint chosen, over its days with an ideal line and the pace needed. */
export function BurndownCard({
  workspaceSlug,
  projectId,
  report,
  sprintId,
  onRecorded,
}: {
  workspaceSlug: string;
  projectId: string;
  report: AgileReport;
  sprintId: string;
  onRecorded: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { sprint, rows } = useBurn(report, sprintId);
  const remainingNow = Number(report.current.points) - Number(report.current.completed_points);
  const pace = sprint ? sprintPace(remainingNow, sprint.end_date, today()) : null;

  async function record() {
    setBusy(true);
    setError("");
    try {
      await agileService.snapshot(workspaceSlug, projectId);
      await onRecorded();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ChartCard
      title="Burndown"
      note={sprint ? `Points left in ${sprint.name}` : "Points left, day by day"}
      facts={[
        ["Points remaining", `${remainingNow} of ${Number(report.current.points)}`, CHART.main],
        ["Blocked", report.current.blocked],
        ["Unestimated", report.current.unestimated],
      ]}
      legend={sprint ? [{ label: "Ideal, to finish on the last day", color: CHART.quiet, dashed: true }] : undefined}
      empty={rows.length === 0 ? t("agile.reports.no_samples_body") : noPoints(rows)}
      table={{
        head: [
          t("agile.reports.col_date"),
          t("agile.reports.col_scope_points"),
          t("agile.reports.col_completed"),
          t("agile.reports.col_remaining"),
        ],
        rows: report.snapshots.map(({ day, totals }) => [
          shortDay(day),
          Number(totals.points),
          Number(totals.completed_points),
          Number(totals.points) - Number(totals.completed_points),
        ]),
      }}
      action={
        <button
          type="button"
          className="h-7 rounded-md px-2 text-12 text-secondary hover:bg-layer-transparent-hover hover:text-primary"
          disabled={busy}
          onClick={() => void record()}
        >
          {busy ? t("agile.reports.recording") : t("agile.reports.record")}
        </button>
      }
    >
      {error && (
        <p role="alert" className="text-12 text-danger-primary">
          {error}
        </p>
      )}
      <BurnChart rows={rows} lines="remaining" />
      {pace && (
        <p className="text-13 text-secondary">
          {pace.daysLeft} day{pace.daysLeft === 1 ? "" : "s"} to go. Finishing on time needs about{" "}
          <span className="font-medium text-primary">{pace.perDay.toFixed(1)} points a day</span>.
        </p>
      )}
    </ChartCard>
  );
}

/** Scope and completed points per daily snapshot: a growing gap means scope is being added. */
export function BurnupCard({ report, sprintId }: { report: AgileReport; sprintId: string }) {
  const { sprint, rows } = useBurn(report, sprintId);
  const points = Number(report.current.points);
  const added = Math.max(0, points - Number(report.snapshots[0]?.totals.points ?? 0));
  return (
    <ChartCard
      title="Burnup"
      note={sprint ? `Points done against the scope of ${sprint.name}` : "Points done against the scope"}
      facts={[
        ["Completed", Number(report.current.completed_points), CHART.done],
        ["In scope", points],
        ["Added since the start", added],
      ]}
      legend={[{ label: "Points in scope", color: CHART.quiet, dashed: true }]}
      empty={rows.length === 0 ? "No daily snapshots yet. Record one from the Burndown chart." : noPoints(rows)}
      table={{
        head: ["Day", "In scope", "Completed"],
        rows: report.snapshots.map(({ day, totals }) => [
          shortDay(day),
          Number(totals.points),
          Number(totals.completed_points),
        ]),
      }}
    >
      <BurnChart rows={rows} lines="completed" />
    </ChartCard>
  );
}

const VELOCITY_BARS = [bar("planned", "Planned", CHART.quiet), bar("completed", "Completed", CHART.done)];

/**
 * What was planned and completed per sprint, oldest first, with the average of the ended ones marked.
 * Counts points, or work items while no sprint has points.
 */
export function VelocityCard({ report }: { report: AgileReport }) {
  const { t } = useTranslation();
  const byPoints = report.velocity.some((cycle) => Number(cycle.points) > 0);
  const unit = byPoints ? "points" : "work items";
  const sprints = report.velocity
    .map((cycle) => ({
      ...cycle,
      planned: byPoints ? Number(cycle.points) : cycle.total,
      done: byPoints ? Number(cycle.completed_points) : cycle.completed,
    }))
    // A copy, so reversing in place is fine (no toReversed in web code).
    // oxlint-disable-next-line unicorn/no-array-reverse
    .reverse();
  const ended = sprints.filter((cycle) => cycle.end_date && cycle.end_date < today());
  const average = ended.length > 0 ? ended.reduce((sum, cycle) => sum + cycle.done, 0) / ended.length : 0;
  return (
    <ChartCard
      title="Velocity"
      note={
        byPoints
          ? "Points planned and completed in each sprint"
          : "Work items planned and completed in each sprint. Give work items points to see points here."
      }
      facts={[["Average completed", average.toFixed(1)]]}
      legend={[
        { label: `Planned ${unit}`, color: CHART.quiet },
        { label: `Completed ${unit}`, color: CHART.done },
      ]}
      empty={sprints.length === 0 ? "No sprints yet." : undefined}
      table={{
        head: [
          t("agile.reports.col_sprint"),
          t("agile.reports.col_items"),
          t("agile.reports.col_points"),
          t("agile.reports.col_completed_points"),
          t("agile.reports.col_completion"),
        ],
        rows: sprints.map((cycle) => [
          cycle.name,
          `${cycle.completed}/${cycle.total}`,
          Number(cycle.points),
          Number(cycle.completed_points),
          `${cycle.planned ? Math.round((cycle.done / cycle.planned) * 100) : 0}%`,
        ]),
      }}
    >
      <BarChart
        className={CHART_HEIGHT}
        margin={CHART_MARGIN}
        tickCount={CHART_TICKS}
        barSize={22}
        data={sprints.map(({ name, planned, done }) => ({ name, planned, completed: done }))}
        bars={VELOCITY_BARS}
        xAxis={{ key: "name" }}
        yAxis={{ key: "planned" }}
        referenceLines={average > 0 ? [{ value: average, label: `Average ${average.toFixed(1)}` }] : undefined}
      />
    </ChartCard>
  );
}

/** How many more sprints the open points need at the average pace. */
export function ForecastCard({ report }: { report: AgileReport }) {
  const { t } = useTranslation();
  return (
    <ChartCard title={t("agile.reports.forecast")} note={t("agile.reports.forecast_note")}>
      <p className="text-13 text-primary">
        {report.forecast_sprints
          ? t("agile.reports.forecast_value", {
              sprints: report.forecast_sprints,
              velocity: Number(report.average_velocity).toFixed(1),
            })
          : t("agile.reports.forecast_empty")}
      </p>
      <p className="text-12 text-secondary">{t("agile.reports.team_health", { count: report.current.iocaine })}</p>
    </ChartCard>
  );
}

/** Sprints as bars across their dates, filled by how much is done, with today marked. */
export function GanttCard({ cycles }: { cycles: TInsights["cycles"] }) {
  const gantt = ganttRows(cycles, today());
  if (!gantt) return <ChartCard title="Gantt chart" empty="No sprints with a start and end date yet." />;
  return (
    <ChartCard
      title="Gantt chart"
      note={`Sprints from ${shortDay(gantt.from)} to ${shortDay(gantt.to)}`}
      legend={[
        { label: "Sprint dates", color: "var(--bg-layer-3-active)" },
        { label: "Work done", color: CHART.done },
        { label: "Today", color: "var(--txt-danger-secondary)" },
      ]}
      table={{
        head: ["Sprint", "Starts", "Ends", "Done"],
        rows: gantt.rows.map((row) => [
          row.name,
          shortDay(row.start_date),
          shortDay(row.end_date),
          `${row.completed} of ${row.scope}`,
        ]),
      }}
    >
      <div className="grid grid-cols-[minmax(0,auto)_1fr_auto] gap-x-4 gap-y-2 text-13">
        {gantt.rows.map((row) => (
          <div key={`${row.name}-${row.start_date}`} className="col-span-3 grid grid-cols-subgrid items-center">
            <span className="max-w-40 min-w-20 truncate text-secondary">{row.name}</span>
            <span className="relative h-7">
              <span
                className="absolute inset-y-1 overflow-hidden rounded-md bg-layer-3-active"
                style={{ left: `${row.left}%`, width: `${Math.max(row.width, 1)}%` }}
                title={`${row.name}: ${row.start_date} to ${row.end_date} · ${row.completed} of ${row.scope} done`}
              >
                <span className="block h-full" style={{ width: `${row.done}%`, backgroundColor: CHART.done }} />
              </span>
              {gantt.today !== null && (
                <span
                  className="absolute -inset-y-1 w-0.5 bg-[var(--txt-danger-secondary)]"
                  style={{ left: `${gantt.today}%` }}
                  title={`Today, ${today()}`}
                />
              )}
            </span>
            <span className="text-right text-primary tabular-nums">
              {row.completed}/{row.scope}
            </span>
          </div>
        ))}
        <span className="col-start-2 flex justify-between text-12 text-tertiary">
          <span>{shortDay(gantt.from)}</span>
          <span>{shortDay(gantt.to)}</span>
        </span>
      </div>
    </ChartCard>
  );
}
