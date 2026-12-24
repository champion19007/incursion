// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

const DAY = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY;

type TSample = { day: string; totals: { points: string; completed_points: string } };
type TSprintDates = { start_date: string | null; end_date: string | null };

const remainingOf = (sample: TSample) => Number(sample.totals.points) - Number(sample.totals.completed_points);

export type TBurnRow = { day: string; scope?: number; completed?: number; remaining?: number; ideal?: number };

/**
 * The burndown and burnup, a row per day. With a sprint's start and end dates there is a row for each
 * of its days (a day without a snapshot has only the ideal), and the ideal runs from the scope on the
 * first snapshot down to zero on the last day. Without dates (the whole project) there is a row per
 * snapshot and no ideal.
 */
export function burnRows(samples: TSample[], sprint?: TSprintDates): TBurnRow[] {
  const rows = samples.map((sample) => ({
    day: sample.day,
    scope: Number(sample.totals.points),
    completed: Number(sample.totals.completed_points),
    remaining: remainingOf(sample),
  }));
  if (!sprint?.start_date || !sprint.end_date || rows.length === 0) return rows;
  const start = dayNumber(sprint.start_date);
  const span = dayNumber(sprint.end_date) - start;
  if (span <= 0) return rows;
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const scope = rows[0]!.scope;
  return Array.from({ length: span + 1 }, (_, index) => {
    const day = new Date((start + index) * DAY).toISOString().slice(0, 10);
    return { ...byDay.get(day), day, ideal: Math.round(scope * (1 - index / span) * 10) / 10 };
  });
}

/** Points left and the pace needed to finish by the sprint's last day (null once it has ended). */
export function sprintPace(remaining: number, endDate: string | null, today: string) {
  if (!endDate) return null;
  const daysLeft = dayNumber(endDate) - dayNumber(today) + 1;
  if (daysLeft <= 0) return null;
  return { daysLeft, perDay: remaining / daysLeft };
}
