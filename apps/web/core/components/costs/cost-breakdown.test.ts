// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import {
  budgetHealth,
  byCategory,
  spentWithin,
  byMonth,
  categoryPlan,
  cumulativeSpend,
  expensesCsv,
  largestExpenses,
  spendRows,
  toCents,
} from "./cost-breakdown";

const expense = (spent_on: string, amount: string, category: string, description = "x") => ({
  id: spent_on + amount,
  spent_on,
  amount,
  category,
  description,
});

describe("cost breakdown", () => {
  const list = [
    expense("2026-11-03", "0.10", "Hosting"),
    expense("2026-11-20", "0.20", "Hosting"),
    expense("2026-12-01", "100.00", "Design"),
    expense("2026-12-02", "5", " "),
  ];

  it("adds amounts exactly, in cents", () => {
    expect(toCents("0.1") + toCents("0.2")).toBe(30);
    expect(toCents("not a number")).toBe(0);
  });

  it("keeps the expenses between two days, both included", () => {
    const days = (range: { start_date?: string; end_date?: string }) => spentWithin(list, range).length;
    expect(days({})).toBe(list.length);
    expect(days({ start_date: "2026-12-02", end_date: "2026-12-02" })).toBe(1);
    expect(days({ end_date: "2026-11-30" })).toBe(list.filter((item) => item.spent_on < "2026-12-01").length);
  });

  it("groups by category (largest first) and by month (oldest first)", () => {
    expect(byCategory(list)).toEqual([
      { label: "Design", cents: 10000 },
      { label: "Uncategorised", cents: 500 },
      { label: "Hosting", cents: 30 },
    ]);
    expect(byMonth(list)).toEqual([
      { label: "2026-11", cents: 30 },
      { label: "2026-12", cents: 10500 },
    ]);
  });

  it("writes CSV, quoting commas and quotes", () => {
    expect(expensesCsv([expense("2026-12-01", "9.99", "Tools", 'Figma, "pro"')], "USD")).toBe(
      'Date,Category,Description,Amount (USD)\n2026-12-01,Tools,"Figma, ""pro""",9.99'
    );
  });
});

describe("budget health and forecast", () => {
  const period = { planned_amount: "1000.00", start_date: "2026-01-01", end_date: "2026-01-10" };

  it("projects the pace so far to the end date and flags a budget heading over", () => {
    // 300 spent over the first 3 of 10 days: 100 a day, so 1000 by the end, then 1000 is not over.
    const onTrack = budgetHealth([expense("2026-01-02", "300.00", "Ops")], period, "2026-01-03");
    expect(onTrack).toMatchObject({ spentCents: 30000, usedPct: 30, elapsedPct: 30, forecastCents: 100000 });
    expect(onTrack.status).toBe("on_track");
    // 400 in 3 days: 1333.33 by the end, and the money runs out on day 8.
    const fast = budgetHealth([expense("2026-01-02", "400.00", "Ops")], period, "2026-01-03");
    expect(fast.status).toBe("at_risk");
    expect(fast.runOutDate).toBe("2026-01-08");
  });

  it("is over once spend passes the budget, and stops the clock at the end date", () => {
    const over = budgetHealth([expense("2026-01-05", "1200.00", "Ops")], period, "2026-03-01");
    expect(over).toMatchObject({ status: "over", elapsedPct: 100, forecastCents: 120000, runOutDate: null });
  });

  it("without a period, paces from the first expense and warns at 80% used", () => {
    const open = { planned_amount: "100.00", start_date: null, end_date: null };
    const health = budgetHealth([expense("2026-01-01", "85.00", "Ops")], open, "2026-01-30");
    expect(health).toMatchObject({ status: "at_risk", elapsedPct: null, forecastCents: null, monthlyBurnCents: 8500 });
    expect(budgetHealth([], open, "2026-01-30").status).toBe("no_spend");
  });
});

describe("spend line, category plan and largest expenses", () => {
  const list = [
    expense("2026-01-03", "50.00", "travel"),
    expense("2026-01-01", "20.00", "Venue"),
    expense("2026-01-03", "5.00", "Food"),
  ];

  it("adds spend up day by day", () => {
    expect(cumulativeSpend(list)).toEqual([
      { day: "2026-01-01", cents: 2000 },
      { day: "2026-01-03", cents: 7500 },
    ]);
  });

  it("lists budgeted categories first (matched in any case), then other spending", () => {
    expect(
      categoryPlan(list, [
        { category: "Travel", amount: "40.00" },
        { category: "Marketing", amount: "10.00" },
      ])
    ).toEqual([
      { label: "Travel", plannedCents: 4000, spentCents: 5000 },
      { label: "Marketing", plannedCents: 1000, spentCents: 0 },
      { label: "Venue", plannedCents: null, spentCents: 2000 },
      { label: "Food", plannedCents: null, spentCents: 500 },
    ]);
  });

  it("picks the biggest expenses", () => {
    expect(largestExpenses(list, 2).map((e) => e.amount)).toEqual(["50.00", "20.00"]);
  });

  it("lays spending, the plan and the forecast out day by day", () => {
    const rows = spendRows(
      [
        { day: "2026-12-01", cents: 1000 },
        { day: "2026-12-03", cents: 3000 },
      ],
      { start_date: "2026-12-01", end_date: "2026-12-05" },
      { plannedCents: 10_000, spentCents: 3000, forecastCents: 5000 },
      "2026-12-03"
    );
    expect(rows).toEqual([
      { day: "2026-12-01", spent: 10, budget: 100, planned: 0 },
      { day: "2026-12-02", spent: 10, budget: 100, planned: 25 },
      { day: "2026-12-03", spent: 30, budget: 100, planned: 50, forecast: 30 },
      { day: "2026-12-04", budget: 100, planned: 75, forecast: 40 },
      { day: "2026-12-05", budget: 100, planned: 100, forecast: 50 },
    ]);
  });
});
