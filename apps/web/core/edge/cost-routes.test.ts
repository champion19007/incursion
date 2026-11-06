/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import { laborCost, money, scaled } from "./cost-routes";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> };
};

const setup = async () => {
  const edge = await createTestEdge();
  const project = await call(edge.context, "POST", "/api/workspaces/acme/projects/", {
    name: "Launch",
    identifier: "LCH",
  });
  const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
  const item = await call(edge.context, "POST", `${base}/issues/`, { name: "Write the plan" });
  return { ...edge, base, itemId: String(item.data.id) };
};

describe("exact money", () => {
  it("reads decimals exactly and rounds half away from zero", () => {
    expect(scaled("12.5", 2)).toBe(1250n);
    expect(scaled("-0.25", 4)).toBe(-2500n);
    expect(scaled("999999999999.99", 2)).toBe(99999999999999n);
    // One cent is 6000 units; 3000 is half a cent.
    expect(money(3000n)).toBe("0.01");
    expect(money(2999n)).toBe("0.00");
    expect(money(-3000n)).toBe("-0.01");
    expect(money(-2999n)).toBe("0.00");
    expect(money(6000n * 123_456n)).toBe("1234.56");
  });

  it("prices each entry at the person's latest rate on that day", () => {
    const rates = [
      { user_id: "a", effective_from: "2026-01-01", hourly_rate: "60.0000" },
      { user_id: "a", effective_from: "2026-03-01", hourly_rate: "90.0000" },
    ];
    const cost = laborCost(
      [
        { user_id: "a", spent_on: "2026-02-01", duration_minutes: 30 },
        { user_id: "a", spent_on: "2026-03-01", duration_minutes: 20 },
        { user_id: "a", spent_on: "2025-12-31", duration_minutes: 15 },
        { user_id: "b", spent_on: "2026-02-01", duration_minutes: 45 },
      ],
      rates
    );
    // 30 min at 60/h is 30.00; 20 min at 90/h is 30.00; the rest has no rate.
    expect(money(cost.units)).toBe("60.00");
    expect(cost).toMatchObject({ minutes: 110, unpriced: 60 });
    // A third of a cent per minute adds up exactly: 1 minute at 0.2/h is 0.00333...
    const tiny = laborCost(
      Array.from({ length: 3 }, () => ({ user_id: "a", spent_on: "2026-01-02", duration_minutes: 1 })),
      [{ user_id: "a", effective_from: "2026-01-01", hourly_rate: "0.2000" }]
    );
    expect(money(tiny.units)).toBe("0.01");
  });
});

describe("budget and costs on edge", () => {
  it("sets the budget once, then changes it", async () => {
    const { context, base } = await setup();
    const empty = await call(context, "GET", `${base}/budget/`);
    expect(empty.data).toEqual({
      budget: null,
      contributors: [{ id: "user-alice", name: "Alice" }],
      summary: null,
    });
    const set = await call(context, "POST", `${base}/budget/`, { currency: "eur", planned_amount: "5000.00" });
    expect(set.data).toMatchObject({ currency: "EUR", planned_amount: "5000.00" });
    const changed = await call(context, "POST", `${base}/budget/`, { currency: "EUR", planned_amount: "6000.00" });
    expect(changed.data).toMatchObject({ id: set.data.id, planned_amount: "6000.00" });
  });

  it("reports labour and expenses within the chosen dates", async () => {
    const { context, base, itemId } = await setup();
    await call(context, "POST", `${base}/budget/`, { currency: "EUR", planned_amount: "100.00" });
    const rate = await call(context, "POST", `${base}/cost-rates/`, {
      member_id: "user-alice",
      hourly_rate: "60.0000",
      effective_from: "2026-01-01",
    });
    expect(rate.data).toMatchObject({ member_id: "user-alice", member_name: "Alice", hourly_rate: "60.0000" });
    for (const [spentOn, minutes] of [
      ["2026-01-10", 90],
      ["2026-02-10", 30],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop -- in order
      await call(context, "POST", `${base}/time-entries/`, {
        issue_id: itemId,
        spent_on: spentOn,
        duration_minutes: minutes,
      });
    }
    await call(context, "POST", `${base}/expenses/`, {
      spent_on: "2026-01-15",
      amount: "20.50",
      category: "Travel",
      description: "Train",
    });

    const all = await call(context, "GET", `${base}/budget/`);
    expect(all.data.summary).toEqual({
      labor_cost: "120.00",
      expense_cost: "20.50",
      known_cost: "140.50",
      remaining: "-40.50",
      minutes: 120,
      unpriced_minutes: 0,
      start_date: null,
      end_date: null,
    });
    const january = await call(context, "GET", `${base}/budget/?start_date=2026-01-01&end_date=2026-01-31`);
    expect(january.data.summary).toMatchObject({ labor_cost: "90.00", known_cost: "110.50", minutes: 90 });
    const backwards = await call(context, "GET", `${base}/budget/?start_date=2026-02-01&end_date=2026-01-01`);
    expect(backwards.status).toBe(400);
  });

  it("lists, edits and removes expenses and rates", async () => {
    const { context, base } = await setup();
    const early = await call(context, "POST", `${base}/expenses/`, {
      spent_on: "2026-01-15",
      amount: "1.00",
      category: "",
      description: "Too early",
    });
    expect(early).toEqual({ status: 400, data: { detail: "Set the budget currency before adding expenses." } });
    await call(context, "POST", `${base}/budget/`, { currency: "EUR", planned_amount: "100.00" });
    const future = await call(context, "POST", `${base}/expenses/`, {
      spent_on: "2999-01-01",
      amount: "1.00",
      description: "Later",
    });
    expect(future.data).toEqual({ spent_on: ["An actual expense cannot be dated in the future."] });
    const expense = await call(context, "POST", `${base}/expenses/`, {
      spent_on: "2026-01-15",
      amount: "20.50",
      category: "Travel",
      description: "Train to the venue",
    });
    const expenseId = String(expense.data.id);
    await call(context, "PATCH", `${base}/expenses/${expenseId}/`, { amount: "25.00" });
    const listed = await call(context, "GET", `${base}/expenses/?search=venue`);
    expect(listed.data).toMatchObject({ count: 1, results: [{ amount: "25.00", category: "Travel" }] });
    expect((await call(context, "DELETE", `${base}/expenses/${expenseId}/`)).status).toBe(204);

    const rate = await call(context, "POST", `${base}/cost-rates/`, {
      member_id: "user-alice",
      hourly_rate: "50.0000",
      effective_from: "2026-01-01",
    });
    expect((await call(context, "GET", `${base}/cost-rates/`)).data.count).toBe(1);
    expect((await call(context, "DELETE", `${base}/cost-rates/${String(rate.data.id)}/`)).status).toBe(204);
  });
});
