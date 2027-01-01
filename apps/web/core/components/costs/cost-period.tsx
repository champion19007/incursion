// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { endOfMonth, format, startOfMonth, startOfYear, subDays, subMonths } from "date-fns";
import { useTranslation } from "@incursion/i18n";
import { CustomSelect } from "@incursion/ui";
import { agileInput } from "@/components/agile/primitives";
import type { CostRange } from "@/services/costs.service";

const day = (date: Date) => format(date, "yyyy-MM-dd");

const PERIODS = {
  all: () => ({}),
  this_month: (now) => ({ start_date: day(startOfMonth(now)), end_date: day(endOfMonth(now)) }),
  last_month: (now) => {
    const month = subMonths(now, 1);
    return { start_date: day(startOfMonth(month)), end_date: day(endOfMonth(month)) };
  },
  last_90: (now) => ({ start_date: day(subDays(now, 89)), end_date: day(now) }),
  this_year: (now) => ({ start_date: day(startOfYear(now)), end_date: day(now) }),
} satisfies Record<string, (now: Date) => CostRange>;
type TPeriod = keyof typeof PERIODS;
const NAMES = Object.keys(PERIODS) as TPeriod[];

type Props = { value: CostRange; onChange: (range: CostRange) => void };

/** Which dates to count: a usual period, or a first and last day of one's own. */
export function PeriodPicker({ value, onChange }: Props) {
  const { t } = useTranslation();
  // oxlint-disable-next-line react/purity -- today's date, read again on every draw
  const now = new Date();
  const matching = NAMES.find((name) => {
    const range: CostRange = PERIODS[name](now);
    return range.start_date === value.start_date && range.end_date === value.end_date;
  });
  const [isCustom, setIsCustom] = useState(matching === undefined);
  const period = isCustom ? "custom" : (matching ?? "custom");
  const setDay = (key: keyof CostRange, date: string) => onChange({ ...value, [key]: date || undefined });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {period === "custom" && (
        <>
          <input
            type="date"
            aria-label={t("agile.costs.first_day")}
            value={value.start_date ?? ""}
            max={value.end_date}
            onChange={(event) => setDay("start_date", event.target.value)}
            className={`${agileInput} w-36`}
          />
          <span className="text-13 text-secondary">{t("agile.costs.to")}</span>
          <input
            type="date"
            aria-label={t("agile.costs.last_day")}
            value={value.end_date ?? ""}
            min={value.start_date}
            onChange={(event) => setDay("end_date", event.target.value)}
            className={`${agileInput} w-36`}
          />
        </>
      )}
      <CustomSelect
        value={period}
        label={t(`agile.costs.period_${period}`)}
        onChange={(next: TPeriod | "custom") => {
          setIsCustom(next === "custom");
          if (next !== "custom") onChange(PERIODS[next](now));
        }}
        buttonClassName="h-8 rounded-md border border-subtle px-2.5 text-13 font-medium text-primary"
      >
        {[...NAMES, "custom" as const].map((name) => (
          <CustomSelect.Option key={name} value={name}>
            {t(`agile.costs.period_${name}`)}
          </CustomSelect.Option>
        ))}
      </CustomSelect>
    </div>
  );
}
