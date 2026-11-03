/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { Link } from "react-router";
import useSWR from "swr";
import { timeTrackingService } from "@/services/time-tracking.service";
import { formatDuration, timeButtonClass } from "./helpers";
import { TimeEntryForm } from "./time-entry-form";

type Props = { workspaceSlug: string; projectId: string; issueId: string; disabled?: boolean };

export function IssueTimeTracking({ workspaceSlug, projectId, issueId, disabled }: Props) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState(false);
  const { data, error, isLoading, mutate } = useSWR(
    disabled ? null : ["issue-time", workspaceSlug, projectId, issueId],
    () => timeTrackingService.list(workspaceSlug, projectId, { issue_id: issueId })
  );
  if (disabled) return null;

  return (
    <section className="space-y-3 border-t border-subtle py-4" aria-label={t("agile.time.title")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-primary">{t("agile.time.title")}</h2>
        <Link to={`/${workspaceSlug}/projects/${projectId}/timesheets`} className={`${timeButtonClass} inline-block`}>
          {t("agile.time.weekly")}
        </Link>
      </div>
      {isLoading && (
        <p role="status" className="text-sm text-secondary">
          {t("agile.time.loading_entries")}
        </p>
      )}
      {error ? (
        <div role="alert" className="text-sm space-y-2 text-primary">
          <p>{t("agile.time.entries_failed")}</p>
          <button type="button" className={timeButtonClass} onClick={() => void mutate()}>
            {t("agile.time.retry_entries")}
          </button>
        </div>
      ) : (
        data && (
          <p className="text-sm text-secondary">
            {data.results.length
              ? t("agile.time.logged_this_week", { duration: formatDuration(data.total_minutes) })
              : t("agile.time.none_this_week")}
          </p>
        )
      )}
      {saved && (
        <p role="status" className="text-sm text-primary">
          {t("agile.time.saved_hint")}
        </p>
      )}
      {adding ? (
        <TimeEntryForm
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          issueId={issueId}
          onSaved={async () => {
            await mutate();
            setSaved(true);
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button
          type="button"
          className={timeButtonClass}
          onClick={() => {
            setAdding(true);
            setSaved(false);
          }}
        >
          {t("agile.time.log_time")}
        </button>
      )}
    </section>
  );
}
