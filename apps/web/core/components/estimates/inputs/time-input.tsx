/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { convertMinutesToHoursAndMinutes } from "@incursion/utils";

type Props = {
  /** Minutes, as the estimate point stores them. */
  value?: string;
  handleEstimateInputValue: (value: string) => void;
};

const inputClass =
  "w-14 border-none bg-transparent px-2 py-2 text-13 focus:border-0 focus:ring-0 focus:outline-none [appearance:textfield]";

/** A time estimate as hours and minutes; the point's value is the total in minutes. */
export function EstimateTimeInput(props: Props) {
  const { value, handleEstimateInputValue } = props;
  const { hours, minutes } = convertMinutesToHoursAndMinutes(Number(value) || 0);
  const update = (nextHours: number, nextMinutes: number) => {
    const total = Math.max(0, Math.floor(nextHours) * 60 + Math.floor(nextMinutes));
    handleEstimateInputValue(total > 0 ? String(total) : "");
  };

  return (
    <div className="flex w-full items-center text-13 text-secondary">
      <input
        type="number"
        min={0}
        aria-label="Hours"
        value={hours || ""}
        placeholder="0"
        onChange={(e) => update(Number(e.target.value) || 0, minutes)}
        className={inputClass}
      />
      <span>h</span>
      <input
        type="number"
        min={0}
        max={59}
        aria-label="Minutes"
        value={minutes || ""}
        placeholder="0"
        onChange={(e) => update(hours, Math.min(59, Number(e.target.value) || 0))}
        className={inputClass}
      />
      <span>m</span>
    </div>
  );
}
