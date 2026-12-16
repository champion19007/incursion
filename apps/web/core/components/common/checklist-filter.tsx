// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";

/** An option; options sharing a `group` are listed under that heading ("Other Members"). */
export type TChecklistOption = { id: string; name: string; color?: string; group?: string };

/**
 * A Shortcut-style filter: a label over an "All" button that opens a checklist. Nothing chosen
 * means all; two or more chosen read "2 States", with an × that clears them.
 */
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
  const summary =
    selected.length === 0
      ? "All"
      : selected.length === 1
        ? (options.find((option) => option.id === selected[0])?.name ?? "1")
        : `${selected.length} ${label}`;
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]);
  const query = search.trim().toLocaleLowerCase();
  const listed = query ? options.filter((option) => option.name.toLocaleLowerCase().includes(query)) : options;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-12 text-secondary">{label}</span>
      <div className="relative flex">
        <details className="relative">
          <summary
            aria-label={`${label}: ${summary}`}
            className={`flex h-8 cursor-pointer list-none items-center gap-1.5 border px-2.5 text-13 font-medium text-primary hover:bg-layer-1-hover ${selected.length > 0 ? "rounded-l-md border-accent-strong bg-accent-subtle" : "rounded-md border-subtle bg-surface-1"}`}
          >
            {icon && <span className="text-tertiary">{icon}</span>}
            <span className="max-w-[120px] truncate">{summary}</span>
            {selected.length === 0 && <ChevronDown className="size-3.5 text-tertiary" />}
          </summary>
          <div className="absolute left-0 z-30 mt-1 max-h-80 w-60 overflow-y-auto rounded-lg border border-subtle bg-surface-1 p-1.5 shadow-raised-200">
            <p className="px-2 py-1 text-12 text-tertiary">Filter by {label}</p>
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
          </div>
        </details>
        {selected.length > 0 && (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => onChange([])}
            className="flex h-8 items-center rounded-r-md border border-l-0 border-accent-strong bg-accent-subtle px-1.5 text-secondary hover:text-primary"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
