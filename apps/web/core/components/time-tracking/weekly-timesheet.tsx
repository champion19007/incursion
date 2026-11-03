/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { Link } from "react-router";
import useSWR from "swr";
import { useUser } from "@/hooks/store/user";
import type { TTimeEntry } from "@/services/time-tracking.service";
import { timeTrackingService } from "@/services/time-tracking.service";
import { formatDuration, timeButtonClass, timeTrackingError } from "./helpers";
import { TimeEntryForm } from "./time-entry-form";
import { FeatureDialog } from "@/components/planning/feature-dialog";

type Props = { workspaceSlug: string; projectId: string };

export function WeeklyTimesheet({ workspaceSlug, projectId }: Props) {
  const { t } = useTranslation();
  const thisMonday = format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");
  const [week, setWeek] = useState(thisMonday);
  const [scope, setScope] = useState<"mine" | "project">("mine");
  const [editing, setEditing] = useState<TTimeEntry | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const { data: user } = useUser();
  const { data, error, isLoading, mutate } = useSWR(["weekly-time", workspaceSlug, projectId, week, scope], () =>
    timeTrackingService.list(workspaceSlug, projectId, { week_start: week, scope })
  );

  function changeWeek(days: number) {
    setWeek(format(addDays(parseISO(week), days), "yyyy-MM-dd"));
    setEditing(null);
    setActionError(null);
    setNotice("");
  }

  async function remove(entry: TTimeEntry) {
    if (
      !window.confirm(
        t("agile.time.delete_confirm", { duration: formatDuration(entry.duration_minutes), item: entry.issue_name })
      )
    )
      return;
    setDeleting(entry.id);
    setActionError(null);
    try {
      await timeTrackingService.remove(workspaceSlug, projectId, entry.id);
      await mutate();
      setNotice(t("agile.time.deleted"));
    } catch (cause) {
      setActionError(timeTrackingError(cause));
    } finally {
      setDeleting(null);
    }
  }

  return (
    <main className="h-full overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-primary">{t("agile.time.weekly")}</h1>
            <p className="text-sm mt-1 text-secondary">{t("agile.time.intro")}</p>
          </div>
          <Link to={`/${workspaceSlug}/projects/${projectId}/issues`} className={`${timeButtonClass} inline-block`}>
            {t("agile.time.open_items")}
          </Link>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2" aria-label={t("agile.time.choose_week")}>
            <button type="button" onClick={() => changeWeek(-7)} className={timeButtonClass}>
              {t("agile.time.previous_week")}
            </button>
            <p className="text-sm px-2 font-medium text-primary">
              {format(parseISO(week), "d MMM yyyy")} to {format(addDays(parseISO(week), 6), "d MMM yyyy")}
            </p>
            <button
              type="button"
              onClick={() => changeWeek(7)}
              disabled={week >= thisMonday}
              className={timeButtonClass}
            >
              {t("agile.time.next_week")}
            </button>
          </div>
          {data?.can_view_project && (
            <label className="text-sm flex items-center gap-2 text-primary">
              {t("agile.time.show")}
              <select
                className={`${timeButtonClass} bg-surface-1`}
                value={scope}
                onChange={(event) => {
                  setScope(event.target.value as "mine" | "project");
                  setEditing(null);
                }}
              >
                <option value="mine">{t("agile.time.my_time")}</option>
                <option value="project">{t("agile.time.project_time")}</option>
              </select>
            </label>
          )}
        </div>
        {isLoading && (
          <p role="status" className="text-sm text-primary">
            {t("agile.time.loading")}
          </p>
        )}
        {error && (
          <div role="alert" className="text-sm space-y-3 rounded border border-subtle p-4 text-primary">
            <p>{t("agile.time.timesheet_failed")}</p>
            <button type="button" onClick={() => void mutate()} className={timeButtonClass}>
              {t("agile.time.retry")}
            </button>
          </div>
        )}
        {actionError && (
          <p role="alert" className="text-sm text-danger-primary">
            {actionError}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-primary">
            {notice}
          </p>
        )}
        {editing && (
          <FeatureDialog title={t("agile.time.edit_entry")} onClose={() => setEditing(null)}>
            <TimeEntryForm
              key={editing.id}
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              issueId={editing.issue_id}
              entry={editing}
              onSaved={async () => {
                await mutate();
                setNotice(t("agile.time.updated"));
                setEditing(null);
              }}
              onCancel={() => setEditing(null)}
            />
          </FeatureDialog>
        )}
        {data && !error && (
          <>
            <section aria-label={t("agile.time.totals")} className="space-y-4 border-y border-subtle py-4">
              <p className="text-base text-primary">
                {scope === "mine" ? t("agile.time.your_total") : t("agile.time.project_total")}:{" "}
                <strong>{formatDuration(data.total_minutes)}</strong>
              </p>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
                {Array.from({ length: 7 }, (_, day) => {
                  const date = addDays(parseISO(week), day);
                  const key = format(date, "yyyy-MM-dd");
                  return (
                    <div key={key}>
                      <dt className="text-sm text-secondary">{format(date, "EEE d")}</dt>
                      <dd className="text-sm mt-1 font-medium text-primary">
                        {formatDuration(data.daily_totals[key] ?? 0)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
            {data.results.length === 0 ? (
              <div className="space-y-2 py-8 text-primary">
                <h2 className="font-medium">{t("agile.time.empty_title")}</h2>
                <p className="text-sm text-secondary">{t("agile.time.empty_body")}</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="text-sm w-full text-left text-primary">
                  <caption className="sr-only">{t("agile.time.caption")}</caption>
                  <thead>
                    <tr className="border-b border-subtle">
                      <th scope="col" className="py-3 pr-4 font-medium">
                        {t("agile.time.date")}
                      </th>
                      <th scope="col" className="py-3 pr-4 font-medium">
                        {t("agile.time.work_item")}
                      </th>
                      {scope === "project" && (
                        <th scope="col" className="py-3 pr-4 font-medium">
                          {t("agile.time.member")}
                        </th>
                      )}
                      <th scope="col" className="py-3 pr-4 font-medium">
                        {t("agile.time.duration")}
                      </th>
                      <th scope="col" className="py-3 pr-4 font-medium">
                        {t("agile.time.note")}
                      </th>
                      <th scope="col" className="py-3 font-medium">
                        {t("agile.time.actions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.results.map((entry) => (
                      <tr key={entry.id} className="border-b border-subtle align-top">
                        <td className="py-3 pr-4 whitespace-nowrap">{format(parseISO(entry.spent_on), "d MMM")}</td>
                        <td className="min-w-40 py-3 pr-4">
                          <Link
                            className="underline underline-offset-2 focus-visible:outline-2"
                            to={`/${workspaceSlug}/projects/${projectId}/issues/${entry.issue_id}`}
                          >
                            {entry.project_identifier}-{entry.sequence_id}: {entry.issue_name}
                          </Link>
                        </td>
                        {scope === "project" && <td className="py-3 pr-4">{entry.user_name}</td>}
                        <td className="py-3 pr-4 whitespace-nowrap">{formatDuration(entry.duration_minutes)}</td>
                        <td className="max-w-sm py-3 pr-4 break-words">{entry.note || t("agile.time.no_note")}</td>
                        <td className="py-3">
                          {entry.user_id === user?.id ? (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className={timeButtonClass}
                                disabled={deleting !== null}
                                onClick={() => {
                                  setEditing(entry);
                                  setNotice("");
                                }}
                              >
                                {t("agile.time.edit")}
                                <span className="sr-only">{t("agile.time.edit_for", { item: entry.issue_name })}</span>
                              </button>
                              <button
                                type="button"
                                className={timeButtonClass}
                                disabled={deleting !== null}
                                onClick={() => void remove(entry)}
                              >
                                {deleting === entry.id ? t("agile.time.deleting") : t("agile.time.delete")}
                                <span className="sr-only"> time for {entry.issue_name}</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-secondary">{t("agile.time.view_only")}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
