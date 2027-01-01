// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Which open work items crossed an SLA line (at risk, then breached) since their last alert, and
// when the next one will. The workspace object's alarm sends the alerts (workspace-do.ts runSla).

import { parseSlaHours, slaHoursFor, slaStatus, type TSqlLike } from "@incursion/edge-sync";

export type TSlaAlert = { itemId: string; projectId: string; startedAt: number; level: 1 | 2; summary: string };

type TOpenItem = {
  id: string;
  project_id: string;
  priority: string;
  sla_started_at: number;
  sla_hours: string;
  alert_started: number | null;
  alert_level: number | null;
};

// ponytail: reads every open item with an SLA on each alarm; fine for thousands of open items,
// add an index on work_items(sla_started_at) if a workspace outgrows that.
const openSlaItems = (sql: TSqlLike) =>
  sql
    .exec(
      `SELECT w.id, w.project_id, w.priority, w.sla_started_at, p.sla_hours,
              a.started_at AS alert_started, a.level AS alert_level
       FROM work_items w
       JOIN projects p ON p.id = w.project_id
       JOIN states s ON s.id = w.state_id
       LEFT JOIN sla_alerts a ON a.work_item_id = w.id
       WHERE w.sla_started_at IS NOT NULL AND w.archived_at IS NULL AND p.archived_at IS NULL
         AND s.state_group NOT IN ('completed', 'cancelled')`
    )
    .toArray() as unknown as TOpenItem[];

/** The open items with their SLA and the alert level already sent for the current clock. */
const tracked = (sql: TSqlLike, nowSeconds: number) =>
  openSlaItems(sql).flatMap((row) => {
    const hours = slaHoursFor(parseSlaHours(row.sla_hours), row.priority);
    const sla = slaStatus(row.sla_started_at, hours, nowSeconds);
    if (!sla || !hours) return [];
    // An alert for an earlier clock (the priority changed since) does not count.
    const sent = row.alert_started === row.sla_started_at ? Number(row.alert_level ?? 0) : 0;
    return [{ row, hours, sla, sent }];
  });

const duration = (hours: number) =>
  hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? "" : "s"}` : `${hours} hour${hours === 1 ? "" : "s"}`;

export const dueSlaAlerts = (sql: TSqlLike, nowSeconds: number): TSlaAlert[] =>
  tracked(sql, nowSeconds).flatMap(({ row, hours, sla, sent }) => {
    const level = sla.status === "breached" ? 2 : sla.status === "at_risk" ? 1 : 0;
    if (level <= sent) return [];
    const priority = row.priority.charAt(0).toUpperCase() + row.priority.slice(1);
    return [
      {
        itemId: row.id,
        projectId: row.project_id,
        startedAt: row.sla_started_at,
        level: level as 1 | 2,
        summary: `${priority}: within ${duration(hours)}`,
      },
    ];
  });

/** When (ms) the next alert falls due, or null when no open item has one left to send. */
export const nextSlaAlertMs = (sql: TSqlLike, nowSeconds: number): number | null => {
  let next = Number.POSITIVE_INFINITY;
  for (const { sla, sent } of tracked(sql, nowSeconds)) {
    if (sent < 1) next = Math.min(next, sla.atRiskAt);
    else if (sent < 2) next = Math.min(next, sla.dueAt);
  }
  return Number.isFinite(next) ? next * 1000 : null;
};
