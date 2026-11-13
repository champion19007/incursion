/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useTranslation } from "@plane/i18n";
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { format } from "date-fns";
import type { TTimeEntry } from "@/services/time-tracking.service";
import { timeTrackingService } from "@/services/time-tracking.service";
import { timeButtonClass, timeInputClass, timeTrackingError } from "./helpers";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  entry?: TTimeEntry;
  onSaved: () => Promise<unknown>;
  onCancel: () => void;
};

export function TimeEntryForm({ workspaceSlug, projectId, issueId, entry, onSaved, onCancel }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [spentOn, setSpentOn] = useState(entry?.spent_on ?? format(new Date(), "yyyy-MM-dd"));
  const [minutes, setMinutes] = useState(entry ? String(entry.duration_minutes) : "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const data = { issue_id: issueId, spent_on: spentOn, duration_minutes: Number(minutes), note };
      if (entry) await timeTrackingService.update(workspaceSlug, projectId, entry.id, data);
      else await timeTrackingService.create(workspaceSlug, projectId, data);
      await onSaved();
      onCancel();
    } catch (cause) {
      setError(timeTrackingError(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded border border-subtle bg-layer-1 p-4"
      aria-label={entry ? t("agile.time.edit_entry") : t("agile.time.log_time")}
    >
      <fieldset disabled={saving} className="space-y-3">
        <legend className="mb-3 text-13 font-medium text-primary">
          {entry ? t("agile.time.edit_entry") : t("agile.time.log_time")}
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-date`} className="mb-1 block text-13 text-primary">
              {t("agile.time.date")}
            </label>
            <input
              id={`${id}-date`}
              type="date"
              required
              max={format(new Date(), "yyyy-MM-dd")}
              value={spentOn}
              onChange={(event) => setSpentOn(event.target.value)}
              className={timeInputClass}
            />
          </div>
          <div>
            <label htmlFor={`${id}-minutes`} className="mb-1 block text-13 text-primary">
              {t("agile.time.duration_minutes")}
            </label>
            <input
              id={`${id}-minutes`}
              type="number"
              required
              min={1}
              max={1440}
              step={1}
              inputMode="numeric"
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              className={timeInputClass}
            />
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-note`} className="mb-1 block text-13 text-primary">
            {t("agile.time.note_optional")}
          </label>
          <textarea
            id={`${id}-note`}
            rows={2}
            maxLength={2000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className={timeInputClass}
          />
        </div>
        {error && (
          <p role="alert" className="text-13 text-danger-primary">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={timeButtonClass}>
            {saving ? t("agile.time.saving") : t("agile.time.save")}
          </button>
          <button type="button" onClick={onCancel} className={timeButtonClass}>
            {t("agile.time.cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
