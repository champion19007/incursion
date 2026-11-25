/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { AgileCycle } from "@/services/agile.service";

type Props = {
  cycle: AgileCycle;
  disabled: boolean;
  save: (availability: number | null) => Promise<void>;
};

/** A sprint's planned points against how many the team can take on (Taiga's "disponibility"). */
export function SprintAvailability(props: Props) {
  const { cycle, disabled, save } = props;
  const [draft, setDraft] = useState(
    cycle.availability === null || cycle.availability === undefined ? "" : String(cycle.availability)
  );
  const planned = Number(cycle.points ?? 0);
  const over = cycle.availability !== null && cycle.availability !== undefined && planned > cycle.availability;

  const commit = async () => {
    const value = draft.trim() === "" ? null : Number(draft);
    if (value === (cycle.availability ?? null)) return;
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Not a number of points",
        message: "Enter 0 or more, or leave it empty.",
      });
      return;
    }
    try {
      await save(value);
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not save availability", message: "Please try again." });
    }
  };

  return (
    <p className={`flex flex-wrap items-center gap-1 text-12 ${over ? "text-danger-primary" : "text-secondary"}`}>
      <span>{cycle.points ?? "0"} points planned of</span>
      <input
        type="number"
        min={0}
        step="any"
        aria-label={`Points the team can take on in ${cycle.name}`}
        placeholder="—"
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="w-16 rounded-sm border border-subtle bg-surface-1 px-1 py-0.5 text-12"
      />
      <span>available{over ? " (over capacity)" : ""}</span>
    </p>
  );
}
