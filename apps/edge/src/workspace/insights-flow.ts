// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Insights from state history (workspace-do.ts insights): cumulative flow and time in state.
// Pure, so they can be tested with a small synthetic history.

export const STATE_GROUPS = ["backlog", "unstarted", "started", "completed", "cancelled"] as const;
type TGroup = (typeof STATE_GROUPS)[number];

export type TFlowItem = { id: string; created_at: number; state_group: string };
/** One state change, oldest first. Group and name are null when the state was since deleted. */
export type TStateChange = {
  work_item_id: string;
  created_at: number;
  old_group: string | null;
  old_name: string | null;
};
export type TFlowDay = { date: string } & Record<TGroup, number>;
export type TStateTime = { state: string; average: number; median: number; stays: number };

const DAY = 24 * 60 * 60;
const oneDecimal = (value: number) => Math.round(value * 10) / 10;

const byItem = (changes: TStateChange[]) => {
  const map = new Map<string, TStateChange[]>();
  for (const change of changes) {
    const list = map.get(change.work_item_id);
    if (list) list.push(change);
    else map.set(change.work_item_id, [change]);
  }
  return map;
};

/**
 * Work items in each state group at the end of each UTC day from `from` (a midnight) through the day
 * of `until`. An item's group at a moment is the old group of its first change after it, else its
 * current group, so only changes since `from` are needed.
 */
export function cumulativeFlow(items: TFlowItem[], changes: TStateChange[], from: number, until: number): TFlowDay[] {
  const history = byItem(changes);
  const days = Math.max(0, Math.floor((until - from) / DAY) + 1);
  return Array.from({ length: days }, (_, index) => {
    const end = from + (index + 1) * DAY;
    const day = { date: new Date((end - DAY) * 1000).toISOString().slice(0, 10) } as TFlowDay;
    for (const group of STATE_GROUPS) day[group] = 0;
    for (const item of items) {
      if (item.created_at >= end) continue;
      const next = history.get(item.id)?.find((change) => change.created_at >= end);
      const group = (next ? next.old_group : item.state_group) as TGroup | null;
      if (group && group in day) day[group] += 1;
    }
    return day;
  });
}

/**
 * Days spent in each started-group state, per state name, for stays that ended at or after `from`.
 * A stay begins at the item's previous state change, or at its creation for the first one.
 */
export function timeInState(items: TFlowItem[], changes: TStateChange[], from: number): TStateTime[] {
  const createdAt = new Map(items.map((item) => [item.id, item.created_at]));
  const stays = new Map<string, number[]>();
  for (const [itemId, list] of byItem(changes)) {
    let entered = createdAt.get(itemId);
    for (const change of list) {
      if (
        entered !== undefined &&
        change.created_at >= from &&
        change.old_group === "started" &&
        change.old_name !== null
      ) {
        const days = stays.get(change.old_name) ?? [];
        days.push((change.created_at - entered) / DAY);
        stays.set(change.old_name, days);
      }
      entered = change.created_at;
    }
  }
  return [...stays]
    .map(([state, values]) => {
      const sorted = values.toSorted((a, b) => a - b);
      return {
        state,
        average: oneDecimal(values.reduce((sum, value) => sum + value, 0) / values.length),
        median: oneDecimal(sorted[Math.floor(sorted.length / 2)]!),
        stays: values.length,
      };
    })
    .toSorted((a, b) => b.average - a.average);
}
