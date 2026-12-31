// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Popover } from "@incursion/propel/popover";
import { toolbarButton } from "./labelled-control";

/** An option; options sharing a `group` are listed under that heading ("Other Members"). */
export type TChecklistOption = { id: string; name: string; color?: string; group?: string };

/** A filter with several choices: "Owners" lets everything through, "Owners: Bob" or "Owners: 2" narrows it. */
export function ChecklistFilter({
  label,
  icon,
  options,
  selected,
  onChange,
  searchable = false,
}: {
  label: string;
  icon?: ReactNode;
  options: TChecklistOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  searchable?: boolean;
}) {
  const [search, setSearch] = useState("");
  const chosen =
    selected.length === 1
      ? (options.find((option) => option.id === selected[0])?.name ?? "1")
      : String(selected.length || "");
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]);
  const query = search.trim().toLocaleLowerCase();
  const listed = query ? options.filter((option) => option.name.toLocaleLowerCase().includes(query)) : options;
  return (
    <Popover>
      <Popover.Button className={toolbarButton(selected.length > 0)}>
        {icon && <span className="text-secondary">{icon}</span>}
        {chosen ? (
          <span className="max-w-48 truncate">
            <span className="text-secondary">{label}:</span> {chosen}
          </span>
        ) : (
          label
        )}
        <ChevronDown className="size-3.5 text-secondary" aria-hidden />
      </Popover.Button>
      <Popover.Panel
        side="bottom"
        align="start"
        positionerClassName="z-20"
        className="max-h-80 w-60 overflow-y-auto rounded-lg border border-subtle bg-surface-1 p-1.5 shadow-raised-200 outline-none"
      >
        {searchable && (
          <input
            type="search"
            aria-label={`Search ${label}`}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="mb-1 h-8 w-full rounded-md border border-subtle bg-surface-1 px-2 text-13 text-primary focus:border-accent-strong focus:outline-none"
          />
        )}
        {listed.length === 0 && (
          <p className="px-2 py-1.5 text-12 text-tertiary">{query ? "No matches." : "Nothing to choose yet."}</p>
        )}
        {listed.map((option, index) => (
          <div key={option.id}>
            {option.group && option.group !== listed[index - 1]?.group && (
              <p className="mt-1 border-t border-subtle px-2 pt-2 pb-1 text-12 font-medium text-tertiary">
                {option.group}
              </p>
            )}
            <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-2 text-13 text-primary hover:bg-layer-1-hover">
              <input type="checkbox" checked={selected.includes(option.id)} onChange={() => toggle(option.id)} />
              {option.color && <span className="size-2 rounded-full" style={{ backgroundColor: option.color }} />}
              <span className="truncate">{option.name}</span>
            </label>
          </div>
        ))}
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="mt-1 h-8 w-full cursor-pointer rounded-sm border-t border-subtle px-2 text-left text-13 text-secondary hover:text-primary"
          >
            Clear
          </button>
        )}
      </Popover.Panel>
    </Popover>
  );
}
