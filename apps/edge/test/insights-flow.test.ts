// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Cumulative flow and time in state (workspace/insights-flow.ts) on a small synthetic history.

import { describe, expect, it } from "vitest";
import { cumulativeFlow, timeInState, type TStateChange } from "../src/workspace/insights-flow";

const DAY = 24 * 60 * 60;
const from = Date.UTC(2026, 8, 7) / 1000; // Monday 2026-09-07
const at = (day: number, hour = 12) => from + day * DAY + hour * 3600;
const change = (id: string, time: number, oldGroup: string | null, oldName: string | null): TStateChange => ({
  work_item_id: id,
  created_at: time,
  old_group: oldGroup,
  old_name: oldName,
});

// a: made before the range in to-do, moved to backlog, started on day 1, in review on day 2, done on day 4.
// b: made on day 2 in to-do, still there. c: made on day 0, In progress since day 3 (open stay).
const items = [
  { id: "a", created_at: from - 10 * DAY, state_group: "completed" },
  { id: "b", created_at: at(2), state_group: "unstarted" },
  { id: "c", created_at: at(0), state_group: "started" },
];
const changes = [
  change("a", from - 9 * DAY, "unstarted", "Todo"), // before the range
  change("a", at(1), "backlog", "Backlog"),
  change("a", at(2), "started", "In progress"),
  change("c", at(3), "unstarted", "Todo"),
  change("a", at(4), "started", "Review"),
];

describe("cumulativeFlow", () => {
  it("counts each item in its group at the end of each day", () => {
    const flow = cumulativeFlow(items, changes, from, at(5, 1));
    expect(flow.map((day) => day.date)).toEqual([
      "2026-09-07",
      "2026-09-08",
      "2026-09-09",
      "2026-09-10",
      "2026-09-11",
      "2026-09-12",
    ]);
    const groups = flow.map(({ backlog, unstarted, started, completed, cancelled }) => [
      backlog,
      unstarted,
      started,
      completed,
      cancelled,
    ]);
    expect(groups).toEqual([
      [1, 1, 0, 0, 0], // day 0: a backlog, c to-do
      [0, 1, 1, 0, 0], // day 1: a started
      [0, 2, 1, 0, 0], // day 2: b made, a in review
      [0, 1, 2, 0, 0], // day 3: c started
      [0, 1, 1, 1, 0], // day 4: a done
      [0, 1, 1, 1, 0],
    ]);
  });

  it("skips a day where the state was since deleted", () => {
    const flow = cumulativeFlow([items[0]!], [change("a", at(1), null, null)], from, at(0));
    expect(flow).toEqual([{ date: "2026-09-07", backlog: 0, unstarted: 0, started: 0, completed: 0, cancelled: 0 }]);
  });
});

describe("timeInState", () => {
  it("averages finished stays in started-group states that ended in the range, per state name", () => {
    expect(timeInState(items, changes, from)).toEqual([
      { state: "Review", average: 2, median: 2, stays: 1 },
      { state: "In progress", average: 1, median: 1, stays: 1 },
    ]);
  });

  it("takes the median of several stays and leaves out stays that ended before the range", () => {
    const many = [
      { id: "x", created_at: from - 20 * DAY, state_group: "completed" },
      { id: "y", created_at: from, state_group: "completed" },
      { id: "z", created_at: from, state_group: "completed" },
    ];
    const history = [
      change("x", from - 10 * DAY, "started", "Doing"), // ended before the range
      change("x", from + 3 * DAY, "started", "Doing"), // 13 days
      change("y", from + 1 * DAY, "started", "Doing"), // 1 day, from creation
      change("z", from + 2 * DAY, "started", "Doing"), // 2 days
    ];
    expect(timeInState(many, history, from)).toEqual([{ state: "Doing", average: 5.3, median: 2, stays: 3 }]);
  });
});
