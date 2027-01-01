// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { cn, renderFormattedDate } from "@incursion/utils";
import { LineChart } from "@incursion/propel/charts/line-chart";
import { StatTile } from "@/components/common/stat-tile";
import {
  BarList,
  CHART,
  CHART_HEIGHT,
  CHART_MARGIN,
  CHART_TICKS,
  ChartCard,
  line,
  shortDay,
} from "@/components/insights/chart-kit";
import { formatProjectAmount as amount } from "@/helpers/project-money";
import type { ProjectBudget, ProjectExpense } from "@/services/costs.service";
import {
  byMonth,
  categoryPlan,
  cumulativeSpend,
  fromCents,
  largestExpenses,
  spendRows,
  type TBudgetHealth,
} from "./cost-breakdown";

const STATUS = {
  over: { label: "Over budget", tone: "text-danger-primary", bar: "bg-danger-primary" },
  at_risk: { label: "At risk", tone: "text-warning-primary", bar: "bg-warning-primary" },
  on_track: { label: "On track", tone: "text-success-primary", bar: "bg-success-primary" },
  no_spend: { label: "No spending yet", tone: "text-secondary", bar: "bg-accent-primary" },
} as const;

/** The headline numbers: budget, spent, remaining, and the forecast (or monthly burn without an end date). */
export function HealthCards({ budget, health }: { budget: ProjectBudget; health: TBudgetHealth }) {
  const money = (cents: number) => amount(budget.currency, fromCents(cents));
  const status = STATUS[health.status];
  const remaining = health.plannedCents - health.spentCents;
  const cards: [string, string, string?][] = [
    [
      "Budget",
      money(health.plannedCents),
      budget.end_date
        ? [budget.start_date, budget.end_date]
            .filter(Boolean)
            .map((date) => renderFormattedDate(date))
            .join(" – ")
        : undefined,
    ],
    ["Spent", money(health.spentCents), `${health.usedPct}% of the budget`],
    [
      remaining < 0 ? "Over by" : "Remaining",
      money(Math.abs(remaining)),
      health.runOutDate ? `Runs out about ${renderFormattedDate(health.runOutDate)} at this pace` : undefined,
    ],
    health.forecastCents !== null
      ? [
          "Forecast at end",
          money(health.forecastCents),
          health.forecastCents > health.plannedCents
            ? `${money(health.forecastCents - health.plannedCents)} over at this pace`
            : `${money(health.plannedCents - health.forecastCents)} to spare at this pace`,
        ]
      : ["Monthly burn", money(health.monthlyBurnCents), "Average per 30 days so far"],
  ];
  return (
    <section aria-label="Budget health" className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(([label, value, note]) => (
          <StatTile key={label} title={label} value={value} note={note} />
        ))}
      </div>
      {health.plannedCents > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-13">
            <span className={cn("font-semibold", status.tone)}>{status.label}</span>
            <span className="text-secondary">
              {health.usedPct}% spent
              {health.elapsedPct !== null && `, with ${health.elapsedPct}% of the period gone`}
            </span>
          </div>
          <div
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- <progress> cannot hold the marker for the time gone
            role="progressbar"
            aria-valuenow={health.usedPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Budget spent"
            className="relative h-2 overflow-hidden rounded-full bg-layer-3-active"
          >
            <div
              className={cn("h-full rounded-full", status.bar)}
              style={{ width: `${Math.min(health.usedPct, 100)}%` }}
            />
            {health.elapsedPct !== null && (
              // Where spend would be if it kept pace with time.
              <span
                className="absolute top-0 h-full w-0.5 bg-inverse"
                style={{ left: `${health.elapsedPct}%` }}
                title={`${health.elapsedPct}% of the period gone`}
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/** Cumulative spend against the budget, with the planned straight line and the forecast to the end date. */
export function SpendChart({
  budget,
  expenses,
  health,
  today,
}: {
  budget: ProjectBudget;
  expenses: ProjectExpense[];
  health: TBudgetHealth;
  today: string;
}) {
  const points = cumulativeSpend(expenses);
  const money = (cents: number) => amount(budget.currency, fromCents(cents));
  const isPlanned = Boolean(budget.start_date && budget.end_date);
  const lines = [
    line("spent", `Spent (${budget.currency})`, CHART.main),
    line("budget", "Budget", "var(--bg-danger-primary)", true),
    ...(isPlanned ? [line("planned", "Planned", CHART.quiet, true)] : []),
    ...(health.forecastCents === null ? [] : [line("forecast", "Forecast", CHART.main, true)]),
  ];
  return (
    <ChartCard
      title="Spend over time"
      note={isPlanned ? undefined : "Set a budget period to see the planned line and the forecast."}
      facts={[["Spent", money(health.spentCents), CHART.main]]}
      legend={lines
        .filter((item) => item.dashedLine)
        .map((item) => ({ label: item.label, color: item.stroke, dashed: true }))}
      empty={points.length === 0 ? "No expenses yet." : undefined}
      table={{
        head: ["Date", "Spent to date"],
        rows: points.map((point) => [shortDay(point.day), money(point.cents)]),
      }}
    >
      <LineChart
        className={CHART_HEIGHT}
        margin={{ ...CHART_MARGIN, left: 0 }}
        tickCount={CHART_TICKS}
        // oxlint-disable-next-line no-map-spread
        data={spendRows(points, budget, health, today).map((row) => ({ ...row, label: shortDay(row.day) }))}
        lines={lines}
        xAxis={{ key: "label" }}
        yAxis={{ key: "spent" }}
      />
    </ChartCard>
  );
}

/** Each category's budget against what was spent, then spending in categories without a budget. */
export function CategoryTable({ budget, expenses }: { budget: ProjectBudget; expenses: ProjectExpense[] }) {
  const rows = categoryPlan(expenses, budget.category_budgets);
  const money = (cents: number) => amount(budget.currency, fromCents(cents));
  return (
    <ChartCard
      title="Budget by category"
      note={
        budget.category_budgets.length === 0
          ? "Spending per category. Add amounts per category in Edit budget to track each one."
          : "Planned against spent, per category"
      }
    >
      {rows.length === 0 ? (
        <p className="py-6 text-center text-12 text-secondary">No categories or expenses yet.</p>
      ) : (
        <table className="w-full text-left text-13">
          <thead className="text-12 text-secondary">
            <tr>
              <th className="font-normal py-1 pr-3">Category</th>
              <th className="font-normal py-1 pr-3 text-right">Budget</th>
              <th className="font-normal py-1 pr-3 text-right">Spent</th>
              <th className="font-normal py-1 pr-3 text-right">Left</th>
              <th className="font-normal w-1/4 py-1">
                <span className="sr-only">Used</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border-subtle)">
            {rows.map((row) => {
              const used = row.plannedCents ? Math.round((row.spentCents / row.plannedCents) * 100) : null;
              const left = row.plannedCents === null ? null : row.plannedCents - row.spentCents;
              return (
                <tr key={row.label}>
                  <td className="max-w-40 truncate py-2 pr-3 text-primary" title={row.label}>
                    {row.label}
                    {row.plannedCents === null && <span className="ml-1 text-12 text-tertiary">(no budget)</span>}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {row.plannedCents === null ? "—" : money(row.plannedCents)}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{money(row.spentCents)}</td>
                  <td
                    className={cn(
                      "py-2 pr-3 text-right tabular-nums",
                      left !== null && left < 0 && "text-danger-primary"
                    )}
                  >
                    {left === null ? "—" : money(left)}
                  </td>
                  <td className="py-2">
                    {used !== null && (
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-layer-3-active">
                          <span
                            className={cn(
                              "block h-full rounded-full",
                              used > 100 ? "bg-danger-primary" : used >= 80 ? "bg-warning-primary" : "bg-accent-primary"
                            )}
                            style={{ width: `${Math.min(used, 100)}%` }}
                          />
                        </span>
                        <span className="w-10 text-right text-12 text-secondary tabular-nums">{used}%</span>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </ChartCard>
  );
}

/** The biggest single expenses, where the money went. */
export function LargestExpenses({ budget, expenses }: { budget: ProjectBudget; expenses: ProjectExpense[] }) {
  const list = largestExpenses(expenses);
  return (
    <ChartCard title="Largest expenses" note="The five biggest single costs">
      {list.length === 0 ? (
        <p className="py-6 text-center text-12 text-secondary">No expenses yet.</p>
      ) : (
        <ul className="divide-y divide-(--border-subtle) text-13">
          {list.map((expense) => (
            <li key={expense.id} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-primary">{expense.description}</span>
                <span className="text-12 text-tertiary">
                  {renderFormattedDate(expense.spent_on)}
                  {expense.category && ` · ${expense.category}`}
                </span>
              </span>
              <span className="shrink-0 text-primary tabular-nums">{amount(budget.currency, expense.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}

/** What each month cost, oldest first. */
export function MonthBars({ budget, expenses }: { budget: ProjectBudget; expenses: ProjectExpense[] }) {
  const months = byMonth(expenses);
  return (
    <ChartCard title="Spending by month" empty={months.length === 0 ? "No expenses in these dates." : undefined}>
      <BarList
        rows={months.map((month) => ({
          key: month.label,
          label: new Date(`${month.label}-01T00:00:00`).toLocaleDateString(undefined, {
            month: "short",
            year: "numeric",
          }),
          value: month.cents,
          text: amount(budget.currency, fromCents(month.cents)),
        }))}
      />
    </ChartCard>
  );
}
