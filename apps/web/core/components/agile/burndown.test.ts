// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { burnRows, sprintPace } from "./burndown";

const sample = (day: string, points: number, done: number) => ({
  day,
  totals: { points: String(points), completed_points: String(done) },
});

describe("burndown rows", () => {
  const samples = [sample("2026-12-01", 30, 0), sample("2026-12-06", 30, 12), sample("2026-12-11", 32, 30)];

  it("has a row for each sprint day, with an ideal from the first scope to zero", () => {
    const rows = burnRows(samples, { start_date: "2026-12-01", end_date: "2026-12-11" });
    expect(rows).toHaveLength(11);
    expect(rows[0]).toEqual({ day: "2026-12-01", scope: 30, completed: 0, remaining: 30, ideal: 30 });
    expect(rows[1]).toEqual({ day: "2026-12-02", ideal: 27 });
    expect(rows[5]).toMatchObject({ remaining: 18, ideal: 15 });
    expect(rows[10]).toMatchObject({ remaining: 2, ideal: 0 });
  });

  it("has a row per snapshot and no ideal without sprint dates", () => {
    const rows = burnRows(samples);
    expect(rows.map((row) => row.day)).toEqual(["2026-12-01", "2026-12-06", "2026-12-11"]);
    expect(rows.every((row) => row.ideal === undefined)).toBe(true);
    expect(burnRows([], { start_date: "2026-12-01", end_date: "2026-12-11" })).toEqual([]);
  });

  it("works out the pace needed, counting today, until the sprint ends", () => {
    expect(sprintPace(10, "2026-12-11", "2026-12-07")).toEqual({ daysLeft: 5, perDay: 2 });
    expect(sprintPace(10, "2026-12-11", "2026-12-12")).toBeNull();
    expect(sprintPace(10, null, "2026-12-07")).toBeNull();
  });
});
