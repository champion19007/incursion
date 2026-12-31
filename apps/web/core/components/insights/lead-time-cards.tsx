// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Reports cards about how long finished work took, from the last 90 days of completed items.
import { BarChart } from "@incursion/propel/charts/bar-chart";
import { ScatterChart } from "@incursion/propel/charts/scatter-chart";
import { bar, CHART, CHART_HEIGHT, CHART_MARGIN, CHART_TICKS, ChartCard, shortDay } from "./chart-kit";
import { days, leadTimeBuckets, type TInsights } from "./insights-charts";

const DAY = 86_400;
const WINDOW = 90 * DAY;
const dayOf = (seconds: number) => shortDay(new Date(seconds * 1000).toISOString().slice(0, 10));
const NOTHING = "Nothing was finished in the last 90 days.";

function DayTick(props: unknown) {
  const { x, y, payload } = props as { x?: number; y?: number; payload?: { value: number } };
  return (
    <text x={x} y={y} dy={16} textAnchor="middle" className="fill-tertiary text-13">
      {payload && dayOf(payload.value)}
    </text>
  );
}

type TTooltip = { active?: boolean; payload?: { payload?: unknown }[] };

/** The item under the pointer. */
function ItemTooltip({ active, payload }: TTooltip) {
  const item = payload?.[0]?.payload as TInsights["completed_items"][number] | undefined;
  if (!active || !item) return null;
  return (
    <div className="max-w-64 rounded-lg border border-subtle bg-surface-1 px-3 py-2 text-12 shadow-raised-200">
      <p className="font-semibold text-primary">{days(item.lead_days)}</p>
      <p className="mt-0.5 text-secondary">
        <span className="whitespace-nowrap">{item.key}</span> · {item.name}
      </p>
      <p className="mt-0.5 text-tertiary">Done {dayOf(item.completed_at)}</p>
    </div>
  );
}

/** Each finished item as a dot: when it was done (across) and how many days it took (up), with median and 85% lines. */
export function LeadTimeScatterCard({ insights }: { insights: TInsights }) {
  const items = insights.completed_items;
  // oxlint-disable-next-line react/purity -- the chart ends today
  const now = Math.max(Date.now() / 1000, ...items.map((item) => item.completed_at));
  const { median, p85 } = insights.lead_time;
  return (
    <ChartCard
      title="Lead time scatter"
      note="Days from created to done, last 90 days"
      facts={[
        ["Items finished", items.length, CHART.main],
        ["Median", days(median)],
        ["85% done within", days(p85)],
      ]}
      empty={items.length === 0 ? NOTHING : undefined}
      table={{
        head: ["Item", "Done", "Lead time"],
        rows: items.map((item) => [`${item.key} · ${item.name}`, dayOf(item.completed_at), days(item.lead_days)]),
      }}
    >
      <ScatterChart
        className={CHART_HEIGHT}
        margin={CHART_MARGIN}
        tickCount={{ x: 4, y: 5 }}
        data={items}
        scatterPoints={[{ key: "lead_days", label: "Days", fill: CHART.main, stroke: "var(--bg-layer-2)" }]}
        xAxis={{ key: "completed_at", domain: [now - WINDOW, now] }}
        yAxis={{ key: "lead_days" }}
        customTicks={{ x: DayTick }}
        referenceLines={[
          ...(median === null ? [] : [{ value: median, label: `Median ${days(median)}` }]),
          ...(p85 === null ? [] : [{ value: p85, label: `85% within ${days(p85)}` }]),
        ]}
        customTooltipContent={ItemTooltip}
      />
    </ChartCard>
  );
}

const ITEMS_BAR = [bar("count", "Work items", CHART.main)];

/** How many finished items took each range of days. */
export function LeadTimeDistributionCard({ insights }: { insights: TInsights }) {
  const buckets = leadTimeBuckets(insights.completed_items);
  return (
    <ChartCard
      title="Lead time distribution"
      note="Items finished in the last 90 days, by days from created to done"
      empty={insights.completed_items.length === 0 ? NOTHING : undefined}
      table={{ head: ["Lead time", "Work items"], rows: buckets.map(({ label, count }) => [label, count]) }}
    >
      <BarChart
        className={CHART_HEIGHT}
        margin={CHART_MARGIN}
        tickCount={CHART_TICKS}
        barSize={24}
        data={buckets}
        bars={ITEMS_BAR}
        xAxis={{ key: "label" }}
        yAxis={{ key: "count" }}
      />
    </ChartCard>
  );
}
