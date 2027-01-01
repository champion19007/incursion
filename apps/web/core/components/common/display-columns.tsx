// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// A table's "Columns" menu: a switch per column. The choice is kept per person on this device, as
// on/off overrides of each column's default, so a column added later shows its default.

import { ChevronDown } from "lucide-react";
import { useLocalStorage } from "@incursion/hooks";
import { Popover } from "@incursion/propel/popover";
import { ToggleSwitch } from "@incursion/ui";
import { useUser } from "@/hooks/store/user";
import { toolbarButton } from "./labelled-control";

export type TDisplayColumn<K extends string = string> = {
  key: K;
  label: string;
  /** Shown unless the person turns it off. */
  shown?: boolean;
  /** Always shown. */
  locked?: boolean;
};

/** The columns to draw, in table order: locked ones, then each one's override or its default. */
export const columnsShown = <K extends string>(columns: TDisplayColumn<K>[], overrides: Partial<Record<K, boolean>>) =>
  columns.filter((column) => column.locked || (overrides[column.key] ?? !!column.shown));

/** Which columns of a table this person shows, kept in this browser. */
export function useDisplayColumns<K extends string>(table: string, columns: TDisplayColumn<K>[]) {
  const { data: user } = useUser();
  const { storedValue, setValue } = useLocalStorage<Partial<Record<K, boolean>>>(
    `display-columns:${table}:${user?.id ?? "me"}`,
    {}
  );
  const overrides = storedValue ?? {};
  const shown = columnsShown(columns, overrides);
  const shownKeys = new Set(shown.map((column) => column.key));
  return {
    shown,
    isShown: (key: K) => shownKeys.has(key),
    toggle: (key: K) => setValue({ ...overrides, [key]: !shownKeys.has(key) }),
  };
}

export function DisplayColumnsMenu<K extends string>({
  columns,
  isShown,
  toggle,
}: {
  columns: TDisplayColumn<K>[];
  isShown: (key: K) => boolean;
  toggle: (key: K) => void;
}) {
  return (
    <Popover>
      <Popover.Button className={toolbarButton()}>
        Columns
        <ChevronDown className="size-3.5 text-secondary" aria-hidden />
      </Popover.Button>
      <Popover.Panel
        side="bottom"
        align="end"
        positionerClassName="z-20"
        className="max-h-96 w-60 overflow-y-auto rounded-lg border border-subtle bg-surface-1 p-1.5 shadow-raised-200 outline-none"
      >
        {columns.map((column) => (
          <div
            key={column.key}
            className="flex min-h-8 items-center justify-between gap-2 rounded-sm px-2 text-13 text-primary hover:bg-layer-1-hover"
          >
            <span className={column.locked ? "text-tertiary" : ""}>{column.label}</span>
            <ToggleSwitch
              label={`Show ${column.label}`}
              value={isShown(column.key)}
              disabled={column.locked}
              onChange={() => toggle(column.key)}
            />
          </div>
        ))}
      </Popover.Panel>
    </Popover>
  );
}
