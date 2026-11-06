/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Budget, cost rates and expenses on the edge backend (phase 4), answering the fork's endpoints
// (Django: app/views/cost.py) from the synced copy. Only project admins' copies hold them, and
// admins' copies hold every time entry, so the cost report is worked out here.

import type { TRow } from "@plane/edge-sync";
import { matches, MEMBER_REQUIRED, page } from "./planning-tools";
import { one, route, rows, write, writeExplained } from "./router";
import { bodyOf, scope, type TScope } from "./routes";
import { EdgeHttpError } from "./session";
import { localToday } from "./time-routes";

const P = "/api/workspaces/:slug/projects/:projectId";
const ADMIN = 20;
const MEMBER = 15;
const ADMINS_ONLY = "Only project administrators can manage budgets, rates and expenses.";

const MESSAGES = {
  codes: {
    member_required: MEMBER_REQUIRED,
    not_a_project_member: MEMBER_REQUIRED,
    project_admin_required: ADMINS_ONLY,
    budget_required: "Set the budget currency before adding rates or expenses.",
    budget_exists: "This project already has a budget. Reload and try again.",
  },
  fields: {
    currency: "Use a three-letter currency code. It cannot change while rates or expenses exist.",
    planned_amount: "Enter an amount from 0 to 1000000000000 with at most 2 decimal places.",
    user_id: "Choose an active member of this project.",
    hourly_rate: "Enter a rate from 0 to 100000000 with at most 4 decimal places.",
    effective_from: "A rate already exists for this member on that date.",
    spent_on: "An actual expense cannot be dated in the future.",
    amount: "Enter an amount from 0.01 to 1000000000000 with at most 2 decimal places.",
    category: "Ensure this field has no more than 80 characters.",
    description: "Describe the expense in up to 2000 characters.",
  },
};

const save = (...args: Parameters<typeof write>) => writeExplained(MESSAGES, ...args);

/** cost.py cost_context: project admins only. */
const adminScope = async (context: Parameters<typeof scope>[0], slug: string, projectId: string) => {
  const s = await scope(context, slug);
  const membership = await one(
    s.copy,
    "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    s.me.id
  );
  const role = Number(membership?.role ?? 0);
  if (role < MEMBER) throw new EdgeHttpError(403, { detail: MEMBER_REQUIRED });
  if (role < ADMIN) throw new EdgeHttpError(403, { detail: ADMINS_ONLY });
  return s;
};

// ---------------------------------------------------------------- exact money

/** A decimal string as a whole number of 1/10^places units: "12.5" with 2 places is 1250n. */
export const scaled = (value: unknown, places: number) => {
  const [whole = "0", fraction = ""] = String(value ?? "0")
    .trim()
    .replace(/^-/, "")
    .split(".");
  const units =
    BigInt(whole || "0") * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, "0").slice(0, places) || "0");
  return String(value ?? "")
    .trim()
    .startsWith("-")
    ? -units
    : units;
};

/**
 * Amounts are added up in 1/600000ths of the currency: a rate has 4 decimal places and is per
 * hour, so minutes x rate needs 10^4 x 60. One cent is 6000 units.
 */
const UNITS_PER_CENT = 6000n;

/** Rounds to cents, half away from zero (Django's ROUND_HALF_UP), as "123.45". */
export const money = (units: bigint) => {
  const negative = units < 0n;
  const cents = ((negative ? -units : units) + UNITS_PER_CENT / 2n) / UNITS_PER_CENT;
  const text = `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
  return negative && cents > 0n ? `-${text}` : text;
};

type TRate = { user_id: string; effective_from: string; hourly_rate: string };
type TEntry = { user_id: string; spent_on: string; duration_minutes: number };

/** Labour cost: each entry at its person's latest rate on or before that day. */
export const laborCost = (entries: TEntry[], rates: TRate[]) => {
  const byUser = new Map<string, TRate[]>();
  for (const rate of rates) byUser.set(rate.user_id, [...(byUser.get(rate.user_id) ?? []), rate]);
  let units = 0n;
  let minutes = 0;
  let unpriced = 0;
  for (const entry of entries) {
    minutes += entry.duration_minutes;
    let applied: TRate | undefined;
    for (const rate of byUser.get(entry.user_id) ?? []) {
      if (rate.effective_from <= entry.spent_on && (!applied || rate.effective_from > applied.effective_from)) {
        applied = rate;
      }
    }
    if (applied) units += BigInt(entry.duration_minutes) * scaled(applied.hourly_rate, 4);
    else unpriced += entry.duration_minutes;
  }
  return { units, minutes, unpriced };
};

// ---------------------------------------------------------------- report

const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** CostFilters: optional start and end dates, start not after end. */
const rangeOf = (params: Record<string, string | undefined>) => {
  const range: { start_date?: string; end_date?: string } = {};
  for (const key of ["start_date", "end_date"] as const) {
    const value = params[key];
    if (value === undefined || value === "") continue;
    if (!isDay(value)) throw new EdgeHttpError(400, { [key]: ["Enter a valid date."] });
    range[key] = value;
  }
  if (range.start_date && range.end_date && range.start_date > range.end_date) {
    throw new EdgeHttpError(400, { non_field_errors: ["Start date must be on or before end date."] });
  }
  return range;
};

const within = (day: unknown, range: ReturnType<typeof rangeOf>) =>
  (!range.start_date || String(day) >= range.start_date) && (!range.end_date || String(day) <= range.end_date);

const budgetOf = (s: TScope, projectId: string) => one(s.copy, "SELECT * FROM budgets WHERE project_id = ?", projectId);

const toBudget = (row: TRow) => ({
  id: String(row.id),
  currency: String(row.currency),
  planned_amount: String(row.planned_amount),
});

const namesOf = async (context: Parameters<typeof scope>[0], slug: string) =>
  new Map((await context.api.members(slug).catch(() => [])).map((m) => [m.userId, m]));

route("GET", `${P}/budget`, async (request, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  const range = rangeOf(request.params);
  const people = await namesOf(context, slug!);
  // Active project members who are workspace admins or members, by name.
  const contributors = (
    await rows(s.copy, "SELECT user_id FROM project_members WHERE project_id = ? AND role >= ?", projectId, MEMBER)
  )
    .map((row) => people.get(String(row.user_id)))
    .filter((person) => person !== undefined && person.role >= MEMBER)
    .map((person) => ({ id: person!.userId, name: person!.displayName }));
  contributors.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  contributors.splice(200);
  const budget = await budgetOf(s, projectId!);
  if (!budget) return { budget: null, contributors, summary: null };

  const entries = (
    await rows(s.copy, "SELECT user_id, spent_on, duration_minutes FROM time_entries WHERE project_id = ?", projectId)
  )
    .filter((row) => within(row.spent_on, range))
    .map((row) => ({
      user_id: String(row.user_id),
      spent_on: String(row.spent_on),
      duration_minutes: Number(row.duration_minutes),
    }));
  const rates = (
    await rows(s.copy, "SELECT user_id, effective_from, hourly_rate FROM cost_rates WHERE project_id = ?", projectId)
  ).map((row) => ({
    user_id: String(row.user_id),
    effective_from: String(row.effective_from),
    hourly_rate: String(row.hourly_rate),
  }));
  const labor = laborCost(entries, rates);
  const expenseUnits = (await rows(s.copy, "SELECT spent_on, amount FROM expenses WHERE project_id = ?", projectId))
    .filter((row) => within(row.spent_on, range))
    .reduce((sum, row) => sum + scaled(row.amount, 2) * UNITS_PER_CENT, 0n);
  const known = labor.units + expenseUnits;
  return {
    budget: toBudget(budget),
    contributors,
    summary: {
      labor_cost: money(labor.units),
      expense_cost: money(expenseUnits),
      known_cost: money(known),
      remaining: money(scaled(budget.planned_amount, 2) * UNITS_PER_CENT - known),
      minutes: labor.minutes,
      unpriced_minutes: labor.unpriced,
      start_date: range.start_date ?? null,
      end_date: range.end_date ?? null,
    },
  };
});

/** Sets the budget: creates it the first time, then changes it. */
route("POST", `${P}/budget`, async (request, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  const input = bodyOf(request.body);
  const fields: Record<string, unknown> = {};
  for (const key of ["currency", "planned_amount"]) if (key in input) fields[key] = input[key];
  const existing = await budgetOf(s, projectId!);
  if (existing) await save(context, s.copy, "budget", "update", String(existing.id), fields);
  else await save(context, s.copy, "budget", "create", context.newId(), { ...fields, project_id: projectId });
  return toBudget((await budgetOf(s, projectId!))!);
});

// ---------------------------------------------------------------- rates

route("GET", `${P}/cost-rates`, async (request, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  const people = await namesOf(context, slug!);
  const list = await rows(
    s.copy,
    "SELECT * FROM cost_rates WHERE project_id = ? ORDER BY effective_from DESC, id",
    projectId
  );
  const result = page(list, request.params);
  return {
    ...result,
    results: result.results.map((row) => ({
      id: String(row.id),
      member_id: String(row.user_id),
      member_name: people.get(String(row.user_id))?.displayName ?? "",
      hourly_rate: String(row.hourly_rate),
      effective_from: String(row.effective_from),
    })),
  };
});

route("POST", `${P}/cost-rates`, async (request, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  if (!(await budgetOf(s, projectId!))) {
    throw new EdgeHttpError(400, { detail: "Set the budget currency before adding rates." });
  }
  const input = bodyOf(request.body);
  const id = context.newId();
  await save(context, s.copy, "cost_rate", "create", id, {
    project_id: projectId,
    user_id: input.member_id,
    hourly_rate: input.hourly_rate,
    effective_from: input.effective_from,
  });
  const row = await one(s.copy, "SELECT * FROM cost_rates WHERE id = ?", id);
  const people = await namesOf(context, slug!);
  return {
    id,
    member_id: String(row?.user_id),
    member_name: people.get(String(row?.user_id))?.displayName ?? "",
    hourly_rate: String(row?.hourly_rate),
    effective_from: String(row?.effective_from),
  };
});

route("DELETE", `${P}/cost-rates/:id`, async (_r, context, { slug, projectId, id }) => {
  const s = await adminScope(context, slug!, projectId!);
  if (!(await one(s.copy, "SELECT 1 FROM cost_rates WHERE id = ? AND project_id = ?", id, projectId))) {
    throw new EdgeHttpError(404, { detail: "Not found." });
  }
  await save(context, s.copy, "cost_rate", "delete", id!);
  return null;
});

// ---------------------------------------------------------------- expenses

const toExpense = (row: TRow) => ({
  id: String(row.id),
  spent_on: String(row.spent_on),
  amount: String(row.amount),
  category: String(row.category ?? ""),
  description: String(row.description),
});

const expenseFields = (body: unknown, timeZone: string | undefined) => {
  const input = bodyOf(body);
  const fields: Record<string, unknown> = {};
  for (const key of ["spent_on", "amount", "category", "description"]) if (key in input) fields[key] = input[key];
  // The person's own date, as Django checks it; the server allows today anywhere on earth.
  if (isDay(fields.spent_on) && fields.spent_on > localToday(timeZone)) {
    throw new EdgeHttpError(400, { spent_on: [MESSAGES.fields.spent_on] });
  }
  return fields;
};

const expenseRow = async (s: TScope, projectId: string, id: string) => {
  const row = await one(s.copy, "SELECT * FROM expenses WHERE id = ? AND project_id = ?", id, projectId);
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  return row;
};

route("GET", `${P}/expenses`, async (request, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  const range = rangeOf(request.params);
  const list = (
    await rows(
      s.copy,
      "SELECT * FROM expenses WHERE project_id = ? ORDER BY spent_on DESC, created_at DESC, id",
      projectId
    )
  ).filter((row) => within(row.spent_on, range) && matches(row.description, request.params.search));
  const result = page(list, request.params);
  return { ...result, results: result.results.map(toExpense) };
});

route("POST", `${P}/expenses`, async (request, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  if (!(await budgetOf(s, projectId!))) {
    throw new EdgeHttpError(400, { detail: "Set the budget currency before adding expenses." });
  }
  const id = context.newId();
  const fields = expenseFields(request.body, request.params.time_zone);
  await save(context, s.copy, "expense", "create", id, { ...fields, project_id: projectId });
  return toExpense(await expenseRow(s, projectId!, id));
});

route("PATCH", `${P}/expenses/:id`, async (request, context, { slug, projectId, id }) => {
  const s = await adminScope(context, slug!, projectId!);
  await expenseRow(s, projectId!, id!);
  const fields = expenseFields(request.body, request.params.time_zone);
  if (Object.keys(fields).length > 0) await save(context, s.copy, "expense", "update", id!, fields);
  return toExpense(await expenseRow(s, projectId!, id!));
});

route("DELETE", `${P}/expenses/:id`, async (_r, context, { slug, projectId, id }) => {
  const s = await adminScope(context, slug!, projectId!);
  await expenseRow(s, projectId!, id!);
  await save(context, s.copy, "expense", "delete", id!);
  return null;
});
