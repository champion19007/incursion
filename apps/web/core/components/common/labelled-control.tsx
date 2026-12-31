// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { SearchIcon } from "@incursion/propel/icons";
import { CustomSelect } from "@incursion/ui";
import { cn } from "@incursion/utils";

/**
 * A toolbar control with a name for screen readers. The name is not drawn: in a page header a small
 * label floating over each control looked unfinished (owner feedback, 2026-11-29).
 */
export function LabelledControl({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a fieldset brings its own border and sizing
    <div className={cn("flex min-w-0 items-center", className)} role="group" aria-label={label}>
      {children}
    </div>
  );
}

/** The toolbar's search box: always open (no icon that expands), Escape clears it. */
export function ToolbarSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="flex h-8 w-28 min-w-0 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 text-tertiary transition-colors focus-within:border-accent-strong focus-within:ring-2 focus-within:ring-accent-strong/20 max-md:h-9 max-md:w-32 max-md:shrink-0 max-md:rounded-full sm:w-44 md:w-56">
      <SearchIcon className="size-3.5 shrink-0" />
      <input
        aria-label={placeholder}
        data-inline-input
        className="w-full min-w-0 border-none bg-transparent text-13 text-primary placeholder:text-placeholder focus:outline-none focus-visible:outline-none"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            onChange("");
            e.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

/** The look of a toolbar button that opens something; its border is strong while it changes the page. */
export const toolbarButton = (isActive = false) =>
  cn(
    "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-subtle px-2.5 text-13 font-medium whitespace-nowrap text-primary hover:bg-layer-transparent-hover",
    isActive && "border-accent-strong"
  );

/** One choice from a short list, written "Group: State" on the button. */
export function ToolbarSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <CustomSelect
      value={value}
      label={
        <span className="truncate">
          <span className="text-secondary">{label}:</span> {options.find((option) => option.value === value)?.label}
        </span>
      }
      onChange={onChange}
      buttonClassName="h-8 max-w-60 rounded-md border border-subtle px-2.5 text-13 font-medium text-primary"
      maxHeight="lg"
    >
      {options.map((option) => (
        <CustomSelect.Option key={option.value} value={option.value}>
          {option.label}
        </CustomSelect.Option>
      ))}
    </CustomSelect>
  );
}

/** Which way a page draws its items: a row of icons, the chosen one filled. */
export function ToolbarViews<T extends string>({
  views,
  value,
  onChange,
}: {
  views: { key: T; label: string; icon: LucideIcon }[];
  value: T;
  onChange: (view: T) => void;
}) {
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
    <div role="group" aria-label="View" className="flex h-8 shrink-0 items-center gap-0.5 rounded-md bg-layer-3 p-0.5">
      {views.map((view) => (
        <button
          key={view.key}
          type="button"
          title={view.label}
          aria-label={view.label}
          aria-pressed={value === view.key}
          onClick={() => onChange(view.key)}
          className="grid h-7 w-8 cursor-pointer place-items-center rounded-sm text-secondary hover:text-primary aria-pressed:bg-layer-2-active aria-pressed:text-primary aria-pressed:shadow-raised-100"
        >
          <view.icon className="size-4" />
        </button>
      ))}
    </div>
  );
}
