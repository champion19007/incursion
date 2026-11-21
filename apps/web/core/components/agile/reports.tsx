import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { Link } from "react-router";
import useSWR from "swr";
import { calculateTimeAgo } from "@plane/utils";
import { planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import { EmptyState } from "./primitives";
import { readableValue } from "./readable-value";

type Props = { workspaceSlug: string; projectId: string };

export function AgileReports({ workspaceSlug, projectId }: Props) {
  const { t } = useTranslation();
  const [scope, setScope] = useState("project");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const report = useSWR(["agile-report", workspaceSlug, projectId, scope], () =>
    agileService.reports(workspaceSlug, projectId, scope)
  );
  const data = report.data;
  const samples = data?.snapshots ?? [];
  const maximum = Math.max(1, ...samples.map((sample) => Number(sample.totals.points)));
  const path = samples
    .map(
      (sample, index) =>
        `${40 + (samples.length > 1 ? index / (samples.length - 1) : 0) * 670},${190 - ((Number(sample.totals.points) - Number(sample.totals.completed_points)) / maximum) * 160}`
    )
    .join(" ");
  async function record() {
    setBusy(true);
    setError("");
    try {
      await agileService.snapshot(workspaceSlug, projectId);
      await report.mutate();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label={t("agile.reports.label")}>
      <div className="qa-section-heading mt-3">
        <h2>{t("agile.reports.heading")}</h2>
        <button type="button" className="qa-button" disabled={busy} onClick={() => void record()}>
          {busy ? t("agile.reports.recording") : t("agile.reports.record")}
        </button>
      </div>
      {report.isLoading && (
        <p role="status" className="qa-empty">
          {t("agile.reports.loading")}
        </p>
      )}
      {(error || report.error) && (
        <p role="alert" className="qa-alert">
          {error || t("agile.reports.load_failed")}
          <button className="qa-button ml-3" onClick={() => void report.mutate()}>
            {t("agile.reports.retry")}
          </button>
        </p>
      )}
      {data && (
        <>
          <div className="qa-toolbar px-0">
            <label className="flex items-center gap-3">
              {t("agile.reports.scope")}
              <select className="qa-input" value={scope} onChange={(event) => setScope(event.target.value)}>
                <option value="project">{t("agile.reports.whole_project")}</option>
                {data.velocity.map((cycle) => (
                  <option key={cycle.id} value={cycle.id}>
                    {cycle.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="qa-report-summary">
            <div>
              <span className="text-12 text-secondary">{t("agile.reports.completed_items")}</span>
              <strong>
                {data.current.completed}
                <span className="text-14 text-secondary"> / {data.current.total}</span>
              </strong>
            </div>
            <div>
              <span className="text-12 text-secondary">{t("agile.reports.completed_points_total")}</span>
              <strong>
                {Number(data.current.completed_points)}
                <span className="text-14 text-secondary"> / {Number(data.current.points)}</span>
              </strong>
            </div>
            <div>
              <span className="text-12 text-secondary">{t("agile.reports.blocked_items")}</span>
              <strong>{data.current.blocked}</strong>
            </div>
            <div>
              <span className="text-12 text-secondary">{t("agile.reports.unestimated")}</span>
              <strong>{data.current.unestimated}</strong>
            </div>
          </div>
          <div className="qa-section-heading mt-6">
            <h2>{t("agile.reports.burndown")}</h2>
            <span className="text-12 text-secondary">{t("agile.reports.daily_observations")}</span>
          </div>
          {samples.length === 0 ? (
            <EmptyState title={t("agile.reports.no_samples_title")}>{t("agile.reports.no_samples_body")}</EmptyState>
          ) : (
            <>
              <svg
                className="qa-chart"
                viewBox="0 0 750 240"
                role="img"
                aria-label={t("agile.reports.chart_label", { count: samples.length })}
              >
                {[0, 0.5, 1].map((fraction) => (
                  <g key={fraction}>
                    <line
                      x1="40"
                      x2="710"
                      y1={190 - fraction * 160}
                      y2={190 - fraction * 160}
                      stroke="currentColor"
                      opacity=".15"
                    />
                    <text x="30" y={194 - fraction * 160} textAnchor="end" fill="currentColor" fontSize="11">
                      {Math.round(maximum * fraction * 100) / 100}
                    </text>
                  </g>
                ))}
                <polyline points={path} fill="none" stroke="var(--bg-accent-primary)" strokeWidth="2.5" />
                {samples.map((sample, index) => (
                  <circle
                    key={sample.day}
                    cx={40 + (samples.length > 1 ? index / (samples.length - 1) : 0) * 670}
                    cy={190 - ((Number(sample.totals.points) - Number(sample.totals.completed_points)) / maximum) * 160}
                    r="4"
                    fill="var(--bg-accent-primary)"
                  >
                    <title>
                      {sample.day}: {Number(sample.totals.points) - Number(sample.totals.completed_points)} remaining
                      points
                    </title>
                  </circle>
                ))}
                <text x="40" y="222" fill="currentColor" fontSize="11">
                  {samples[0]?.day}
                </text>
                <text x="710" y="222" textAnchor="end" fill="currentColor" fontSize="11">
                  {samples.length > 1 ? samples.at(-1)?.day : ""}
                </text>
              </svg>
              <details className="mb-4">
                <summary className="min-h-8 cursor-pointer text-12 text-secondary">
                  {t("agile.reports.view_daily")}
                </summary>
                <div className="overflow-x-auto">
                  <table className="qa-table">
                    <thead>
                      <tr>
                        <th>{t("agile.reports.col_date")}</th>
                        <th>{t("agile.reports.col_scope_points")}</th>
                        <th>{t("agile.reports.col_completed")}</th>
                        <th>{t("agile.reports.col_remaining")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {samples.map((sample) => (
                        <tr key={sample.day}>
                          <td>{sample.day}</td>
                          <td>{sample.totals.points}</td>
                          <td>{sample.totals.completed_points}</td>
                          <td>{Number(sample.totals.points) - Number(sample.totals.completed_points)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
          <p className="text-12 leading-5 text-secondary">{t("agile.reports.snapshot_note")}</p>
          <p className="mt-4 text-13 text-secondary">
            {t("agile.reports.team_health", { count: data.current.iocaine })}
          </p>
          <div className="qa-section-heading mt-7">
            <h2>{t("agile.reports.velocity")}</h2>
            <span className="text-12 text-secondary">{t("agile.reports.velocity_hint")}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="qa-table">
              <thead>
                <tr>
                  <th>{t("agile.reports.col_sprint")}</th>
                  <th>{t("agile.reports.col_items")}</th>
                  <th>{t("agile.reports.col_points")}</th>
                  <th>{t("agile.reports.col_completed_points")}</th>
                  <th>{t("agile.reports.col_completion")}</th>
                </tr>
              </thead>
              <tbody>
                {data.velocity.map((cycle) => (
                  <tr key={cycle.id}>
                    <td>{cycle.name}</td>
                    <td>
                      {cycle.completed}/{cycle.total}
                    </td>
                    <td>{cycle.points}</td>
                    <td>{cycle.completed_points}</td>
                    <td className="min-w-28">
                      <div className="qa-progress">
                        <span
                          style={{
                            width: `${Number(cycle.points) ? (Number(cycle.completed_points) / Number(cycle.points)) * 100 : 0}%`,
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-6 rounded border border-subtle p-4">
            <h3 className="text-13 font-medium">{t("agile.reports.forecast")}</h3>
            <p className="mt-2 text-13 text-secondary">
              {data.forecast_sprints
                ? t("agile.reports.forecast_value", {
                    sprints: data.forecast_sprints,
                    velocity: Number(data.average_velocity).toFixed(1),
                  })
                : t("agile.reports.forecast_empty")}
            </p>
            <p className="mt-2 text-12 text-secondary">{t("agile.reports.forecast_note")}</p>
          </div>
        </>
      )}
    </section>
  );
}

export function AgileTimeline({ workspaceSlug, projectId }: Props) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const timeline = useSWR(["agile-timeline", workspaceSlug, projectId, page], () =>
    agileService.timeline(workspaceSlug, projectId, page)
  );
  return (
    <section aria-label={t("agile.reports.activity")}>
      <div className="qa-section-heading mt-3">
        <h2>
          {t("agile.reports.activity")}
          <span className="qa-count">{t("agile.reports.events", { count: timeline.data?.count ?? 0 })}</span>
        </h2>
      </div>
      {timeline.isLoading && (
        <p className="qa-empty" role="status">
          {t("agile.reports.loading_activity")}
        </p>
      )}
      {timeline.error && (
        <p className="qa-alert" role="alert">
          {t("agile.reports.activity_failed")}{" "}
          <button className="qa-button" onClick={() => void timeline.mutate()}>
            {t("agile.reports.retry")}
          </button>
        </p>
      )}
      {timeline.data?.results.map((event) => {
        const before = readableValue(event.old_value);
        const after = readableValue(event.new_value);
        const showChange = (before || after) && !["description", "description_html"].includes(event.field);
        return (
          <article key={event.id} className="flex gap-3 border-b border-subtle py-3">
            <span className="qa-avatar shrink-0" aria-hidden="true">
              {event.actor.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 text-13">
                  <strong className="font-medium">{event.actor}</strong> {event.verb}{" "}
                  {event.field?.replaceAll("_", " ") || "work item"}
                </p>
                <time
                  className="shrink-0 text-12 text-secondary"
                  dateTime={event.created_at}
                  title={new Date(event.created_at).toLocaleString()}
                >
                  {calculateTimeAgo(event.created_at)}
                </time>
              </div>
              <Link
                className="text-13 text-secondary hover:text-accent-primary hover:underline"
                to={`/${workspaceSlug}/browse/${event.identifier}/`}
              >
                {event.identifier} · {event.name}
              </Link>
              {showChange && (
                <p className="mt-1 line-clamp-2 text-12 break-words text-secondary">
                  {before ? `${before} → ` : ""}
                  {after || t("agile.reports.removed")}
                </p>
              )}
            </div>
          </article>
        );
      })}
      {timeline.data?.count === 0 && (
        <EmptyState title={t("agile.reports.no_activity_title")}>{t("agile.reports.no_activity_body")}</EmptyState>
      )}
      {(page > 1 || timeline.data?.next_page) && (
        <div className="qa-pagination">
          <span className="text-12 text-secondary">{t("agile.workbench.page_number", { page })}</span>
          <button className="qa-button" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>
            {t("agile.reports.previous")}
          </button>
          <button
            className="qa-button"
            disabled={!timeline.data?.next_page}
            onClick={() => setPage((value) => value + 1)}
          >
            {t("agile.reports.next")}
          </button>
        </div>
      )}
    </section>
  );
}
