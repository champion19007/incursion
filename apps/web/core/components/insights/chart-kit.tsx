// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What every Reports and Budget chart shares: its card, its colours, bars with names, and its table.
import type { ReactNode } from "react";
import { useState } from "react";
import { ChartColumn, Table2 } from "lucide-react";
import type { TBarItem, TLineItem } from "@incursion/types";
import { cn } from "@incursion/utils";

/** Checked against both themes' cards for contrast and colour-blind readers. Finished work is always green. */
export const CHART = { main: "#338ced", done: "#16a34a", quiet: "#a3a3a3" };

/** Room for the axis numbers without the wide gap the charts leave by default. */
export const CHART_MARGIN = { top: 16, right: 26, bottom: 4, left: -24 };
export const CHART_HEIGHT = "h-60 w-full";
export const CHART_TICKS = { y: 5 };

/** "2026-09-07" as "Sep 7". */
export const shortDay = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** A set of bars for the shared chart. */
export const bar = <T extends string>(key: T, label: string, fill: string): TBarItem<T> => ({
  key,
  label,
  fill,
  // Each its own stack, so bars stand side by side.
  stackId: key,
  textClassName: "",
  showTopBorderRadius: () => true,
});

/** A line for the shared chart. */
export const line = <T extends string>(key: T, label: string, color: string, dashedLine = false): TLineItem<T> => ({
  key,
  label,
  stroke: color,
  fill: color,
  dashedLine,
  showDot: false,
  smoothCurves: false,
});

export type TTable = { head: string[]; rows: (string | number)[][] };
type TMark = { label: string; color: string; dashed?: boolean };

function Mark({ color, dashed }: Omit<TMark, "label">) {
  return dashed ? (
    <span className="w-3.5 shrink-0 border-t-2 border-dashed" style={{ borderColor: color }} aria-hidden="true" />
  ) : (
    <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} aria-hidden="true" />
  );
}

/** A table of the chart's numbers. */
function DataTable({ head, rows }: TTable) {
  return (
    <div className="max-h-64 overflow-auto">
      <table className="w-full text-left text-12">
        <thead className="sticky top-0 bg-layer-2 text-tertiary">
          <tr>
            {head.map((name) => (
              <th key={name} className="font-normal py-1.5 pr-4">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-(--border-subtle) text-secondary tabular-nums">
          {rows.map((row) => (
            <tr key={row.join("|")}>
              {row.map((cell, index) => (
                <td key={head[index]} className={cn("py-1.5 pr-4", index === 0 && "text-primary")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * One chart in a card: a title, a short note, its key numbers, then the chart or the same numbers
 * as a table. A key number with a colour also names that colour in the chart; `legend` names the rest.
 */
export function ChartCard({
  title,
  note,
  facts,
  legend,
  action,
  table,
  empty,
  children,
}: {
  title: string;
  note?: ReactNode;
  facts?: [label: string, value: string | number, color?: string][];
  legend?: TMark[];
  action?: ReactNode;
  table?: TTable;
  /** Shown instead of the chart when there is nothing to draw. */
  empty?: ReactNode;
  children?: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  const Icon = asTable ? ChartColumn : Table2;
  const label = asTable ? "Show chart" : "Show table";
  return (
    <section
      aria-label={title}
      className="flex h-full min-w-0 flex-col gap-4 rounded-xl border border-subtle bg-layer-2 p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-14 font-semibold text-primary">{title}</h3>
          {note && <p className="mt-0.5 text-12 text-tertiary">{note}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          {table && !empty && (
            <button
              type="button"
              onClick={() => setAsTable(!asTable)}
              aria-label={`${label}: ${title}`}
              title={label}
              className="grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-transparent-hover hover:text-primary"
            >
              <Icon className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
      {empty ? (
        <p className="flex flex-1 items-center justify-center py-8 text-center text-13 text-tertiary">{empty}</p>
      ) : (
        <>
          {facts && (
            <dl className="flex flex-wrap gap-x-8 gap-y-3">
              {facts.map(([name, value, color]) => (
                <div key={name}>
                  <dt className="flex items-center gap-1.5 text-12 text-secondary">
                    {color && <Mark color={color} />}
                    {name}
                  </dt>
                  <dd className="mt-0.5 text-20 font-semibold text-primary">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {asTable && table ? <DataTable {...table} /> : children}
          {legend && !asTable && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-12 text-secondary">
              {legend.map((mark) => (
                <li key={mark.label} className="flex items-center gap-1.5">
                  <Mark color={mark.color} dashed={mark.dashed} />
                  {mark.label}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export type TBarRow = {
  key: string;
  label: string;
  icon?: ReactNode;
  value: number;
  /** The whole this value is part of: the bar then fills a track instead of being compared with the others. */
  of?: number;
  text: string;
  /** More to read when pointing at the row. */
  title?: string;
};

/** Named rows, each with a bar and its number. */
export function BarList({ rows, color = CHART.main }: { rows: TBarRow[]; color?: string }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="grid grid-cols-[minmax(0,auto)_1fr_auto]">
      {rows.map((row) => (
        <li
          key={row.key}
          title={row.title}
          className="col-span-3 -mx-2 grid min-h-9 grid-cols-subgrid items-center gap-x-4 rounded-md px-2 text-13 hover:bg-layer-transparent-hover"
        >
          <span className="flex max-w-40 min-w-24 items-center gap-2 text-secondary">
            {row.icon}
            <span className="truncate">{row.label}</span>
          </span>
          <span className={cn("h-2 min-w-0 overflow-hidden rounded-full", row.of !== undefined && "bg-layer-3")}>
            <span
              className="block h-full rounded-full"
              style={{ width: `${(row.value / Math.max(1, row.of ?? max)) * 100}%`, backgroundColor: color }}
            />
          </span>
          <span className="text-right whitespace-nowrap text-primary tabular-nums">{row.text}</span>
        </li>
      ))}
    </ul>
  );
}
