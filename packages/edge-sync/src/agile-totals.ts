// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Agile report totals (Django: app/views/agile_operations.py `totals`). Shared so the server's
// daily snapshots and the browser's live report count the same way.

export type TAgileTotals = {
  total: number;
  completed: number;
  blocked: number;
  points: string;
  completed_points: string;
  unestimated: number;
  iocaine: number;
};

/** A work item joined with its agile details and state, as both sides read it from SQLite. */
export type TTotalsRow = {
  parent_id?: unknown;
  state_group?: unknown;
  kind?: unknown;
  role_points?: unknown;
  estimate_value?: unknown;
  blocked_note?: unknown;
  is_iocaine?: unknown;
};

/** Hundredths as Django prints a sum of estimates: "0", "12", "4.5", "0.25". */
const points = (hundredths: number) => {
  const whole = Math.trunc(hundredths / 100);
  const rest = Math.abs(hundredths % 100);
  if (rest === 0) return String(whole);
  return `${whole}.${String(rest).padStart(2, "0").replace(/0$/, "")}`;
};

/**
 * An item's points in hundredths, which add up exactly (at most two decimal places), or null when
 * it has none: what its estimation roles add up to, else the estimate chosen on the work item.
 */
export const itemPoints = (item: Pick<TTotalsRow, "role_points" | "estimate_value">): number | null => {
  const values = Object.values(rolePoints(item)).filter((value) => value !== null && value !== undefined);
  if (values.length > 0) return values.reduce<number>((sum, value) => sum + Math.round(Number(value) * 100), 0);
  if (item.estimate_value === null || item.estimate_value === undefined) return null;
  const estimate = Math.round(Number(item.estimate_value) * 100);
  return Number.isNaN(estimate) ? null : estimate;
};

const rolePoints = (item: Pick<TTotalsRow, "role_points">) => {
  try {
    return JSON.parse(String(item.role_points ?? "{}")) as Record<string, unknown>;
  } catch {
    return {};
  }
};

/**
 * Counts stories and issues (not tasks or epics), done and blocked ones, their points and done
 * points, and how many miss an estimate for a configured role. "Iocaine" items count whatever
 * their kind.
 */
export const agileTotals = (items: TTotalsRow[], roleIds: string[]): TAgileTotals => {
  const result = { total: 0, completed: 0, blocked: 0, unestimated: 0, iocaine: 0 };
  let all = 0;
  let done = 0;
  for (const item of items) {
    const hasDetails = typeof item.kind === "string";
    if (item.is_iocaine === 1) result.iocaine += 1;
    if (hasDetails ? item.kind === "task" || item.kind === "epic" : Boolean(item.parent_id)) continue;
    const values = rolePoints(item);
    const estimate = itemPoints(item) ?? 0;
    const hasRoles = Object.values(values).some((value) => value !== null && value !== undefined);
    const completed = item.state_group === "completed";
    result.total += 1;
    if (completed) result.completed += 1;
    if (typeof item.blocked_note === "string" && item.blocked_note !== "") result.blocked += 1;
    const missing = roleIds.some((id) => values[id] === null || values[id] === undefined);
    if (missing && (hasRoles || itemPoints(item) === null)) result.unestimated += 1;
    all += estimate;
    if (completed) done += estimate;
  }
  return { ...result, points: points(all), completed_points: points(done) };
};

/** A snapshot's id: the scope (a project or cycle id) and the day, so a day has one per scope. */
export const agileSnapshotId = (scopeId: string, day: string) => `${scopeId}_${day.replaceAll("-", "")}`;

/** The number chosen as work item `w`'s estimate, while its project estimates in points. */
export const ESTIMATE_VALUE = `(
    SELECT ep.value FROM estimate_points ep JOIN estimates es ON es.id = ep.estimate_id AND es.type = 'points'
    JOIN projects pe ON pe.estimate = es.id WHERE ep.id = w.estimate_point
  ) AS estimate_value`;

/** The SQL both sides use to read items for totals. */
export const TOTALS_SELECT = `
  SELECT w.id, w.parent_id, w.cycle_id, st.state_group, a.kind, a.role_points, a.blocked_note, a.is_iocaine,
    ${ESTIMATE_VALUE}
  FROM work_items w LEFT JOIN agile_items a ON a.id = w.id LEFT JOIN states st ON st.id = w.state_id`;
