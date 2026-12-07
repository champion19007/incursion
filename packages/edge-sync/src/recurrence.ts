// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Shared recurring work-item schedule parser and UTC occurrence stepper used by both the server DO
// alarm engine (apps/edge) and the browser edge router (apps/web).

export type TRecurrenceFrequency = "daily" | "weekly" | "monthly";

export type TParsedRecurrence = {
  name: string;
  frequency: TRecurrenceFrequency;
  interval: number;
  day_of_week: number | null;
  day_of_month: number | null;
  next_run_at: number;
};

const WEEKDAYS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  sundays: 0,
  mon: 1,
  monday: 1,
  mondays: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  tuesdays: 2,
  wed: 3,
  wednesday: 3,
  wednesdays: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  thursdays: 4,
  fri: 5,
  friday: 5,
  fridays: 5,
  sat: 6,
  saturday: 6,
  saturdays: 6,
};

const DAY_SECONDS = 86_400;
const DEFAULT_RUN_HOUR_UTC = 9;

const daysInMonthUtc = (year: number, monthIndex: number) => new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

const utcMorningSeconds = (year: number, monthIndex: number, day: number) =>
  Math.floor(Date.UTC(year, monthIndex, day, DEFAULT_RUN_HOUR_UTC, 0, 0) / 1000);

/** Advances a rule's schedule strictly past `afterSeconds` without drifting past month-end. */
export const computeNextRunAt = (
  schedule: {
    frequency: TRecurrenceFrequency;
    interval: number;
    day_of_week: number | null;
    day_of_month: number | null;
  },
  afterSeconds = Math.floor(Date.now() / 1000)
): number => {
  const step = Math.max(1, Math.min(52, Math.floor(schedule.interval || 1)));
  const base = new Date(afterSeconds * 1000);
  let candidate = utcMorningSeconds(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate());

  if (schedule.frequency === "daily") {
    while (candidate <= afterSeconds) candidate += step * DAY_SECONDS;
    return candidate;
  }

  if (schedule.frequency === "weekly") {
    const targetDow =
      schedule.day_of_week !== null && schedule.day_of_week >= 0 && schedule.day_of_week <= 6
        ? schedule.day_of_week
        : base.getUTCDay();
    const diff = (targetDow - base.getUTCDay() + 7) % 7;
    candidate += diff * DAY_SECONDS;
    while (candidate <= afterSeconds) candidate += step * 7 * DAY_SECONDS;
    return candidate;
  }

  const targetDom =
    schedule.day_of_month !== null && schedule.day_of_month >= 1 && schedule.day_of_month <= 31
      ? schedule.day_of_month
      : base.getUTCDate();
  let year = base.getUTCFullYear();
  let month = base.getUTCMonth();
  for (let guard = 0; guard < 120; guard += 1) {
    const day = Math.min(targetDom, daysInMonthUtc(year, month));
    const ts = utcMorningSeconds(year, month, day);
    if (ts > afterSeconds) return ts;
    month += step;
    year += Math.floor(month / 12);
    month %= 12;
  }
  return afterSeconds + 30 * DAY_SECONDS;
};

/**
 * Parses short natural-language phrases like:
 * - "every Monday: standup notes"
 * - "every 2 weeks on Friday: sprint demo"
 * - "every month on the 1st: billing audit"
 * - "daily: check intake queue"
 */
export const parseRecurrenceText = (
  raw: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): TParsedRecurrence | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let schedulePart = "";
  let titlePart = "";
  const sepMatch = /^(.+?)\s*[:\-–]\s+(.+)$/.exec(trimmed);
  if (sepMatch) {
    schedulePart = sepMatch[1]!.trim();
    titlePart = sepMatch[2]!.trim();
  } else {
    const bareMatch =
      /^(daily|weekly|monthly|every\s+(?:day|week|month|\d+\s+(?:days?|weeks?|months?)|(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)[a-z]*))\s+(.+)$/i.exec(
        trimmed
      );
    if (!bareMatch) return null;
    schedulePart = bareMatch[1]!.trim();
    titlePart = bareMatch[2]!.trim();
  }

  const cleanTitle = titlePart.slice(0, 255);
  if (!cleanTitle) return null;

  const low = schedulePart.toLowerCase();
  const intervalMatch = /\bevery\s+(\d+)\s+(day|days|week|weeks|month|months)\b/.exec(low);
  const interval = intervalMatch ? Math.max(1, Math.min(52, Number(intervalMatch[1]))) : 1;

  let frequency: TRecurrenceFrequency | null = null;
  let day_of_week: number | null = null;
  let day_of_month: number | null = null;

  const weekdayMatch =
    /\b(sundays?|mondays?|tues(?:days?)?|wed(?:nesdays?)?|thu(?:rs?(?:days?)?)?|fridays?|saturdays?|sun|mon|tue|wed|thu|fri|sat)\b/.exec(
      low
    );
  if (weekdayMatch) {
    day_of_week = WEEKDAYS[weekdayMatch[1]!] ?? null;
    if (day_of_week !== null) frequency = "weekly";
  }

  const domMatch = /\b(?:on\s+(?:the\s+)?)?(\d{1,2})(?:st|nd|rd|th)?\b/.exec(
    low.replace(/\bevery\s+\d+\s+(?:day|days|week|weeks|month|months)\b/, "")
  );
  if (/\bmonth|monthly\b/.test(low)) {
    frequency = "monthly";
    if (domMatch) {
      const parsedDom = Number(domMatch[1]);
      if (parsedDom >= 1 && parsedDom <= 31) day_of_month = parsedDom;
    }
    if (day_of_month === null) day_of_month = 1;
  } else if (/\bweek|weekly\b/.test(low) || frequency === "weekly") {
    frequency = "weekly";
  } else if (/\bdaily\b|\bevery\s+day\b|\bevery\s+\d+\s+days?\b/.test(low)) {
    frequency = "daily";
  }

  if (!frequency) return null;
  const next_run_at = computeNextRunAt({ frequency, interval, day_of_week, day_of_month }, nowSeconds);
  return { name: cleanTitle, frequency, interval, day_of_week, day_of_month, next_run_at };
};
