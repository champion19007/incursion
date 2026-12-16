// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Service level agreements: a project gives each priority a number of hours. The clock starts when
// a work item is created with, or moved to, a priority that has hours (the server stamps
// work_items.sla_started_at), and stops counting once the item is completed or cancelled.
// The server (alerts) and the web app (badges) both read the rules through this file.

export const SLA_PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export type TSlaPriority = (typeof SLA_PRIORITIES)[number];
/** projects.sla_hours: hours per priority; a priority left out has no SLA. */
export type TSlaHours = Partial<Record<TSlaPriority, number>>;
export type TSlaStatus = "on_track" | "at_risk" | "breached";

/** A year, the longest SLA a project can set. */
export const MAX_SLA_HOURS = 8760;
/** After this share of the time, a work item is at risk. */
export const SLA_AT_RISK_SHARE = 0.75;

const isSlaPriority = (key: string): key is TSlaPriority => (SLA_PRIORITIES as readonly string[]).includes(key);
const isSlaHours = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_SLA_HOURS;

/** The rules in a stored value, dropping anything that is not a known priority with valid hours. */
export const parseSlaHours = (value: unknown): TSlaHours => {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const rules: TSlaHours = {};
  for (const [key, hours] of Object.entries(parsed)) if (isSlaPriority(key) && isSlaHours(hours)) rules[key] = hours;
  return rules;
};

export const slaHoursFor = (rules: TSlaHours, priority: unknown): number | null =>
  typeof priority === "string" && isSlaPriority(priority) ? (rules[priority] ?? null) : null;

/**
 * Where an open work item stands against its SLA, with the times (seconds) it turns at risk and
 * breached; null when it has none. Completed and cancelled items have none: the caller checks.
 */
export const slaStatus = (startedAt: number | null | undefined, hours: number | null, nowSeconds: number) => {
  if (startedAt === null || startedAt === undefined || !hours) return null;
  const dueAt = startedAt + hours * 3600;
  const atRiskAt = startedAt + Math.round(hours * 3600 * SLA_AT_RISK_SHARE);
  const status: TSlaStatus = nowSeconds >= dueAt ? "breached" : nowSeconds >= atRiskAt ? "at_risk" : "on_track";
  return { status, atRiskAt, dueAt };
};
