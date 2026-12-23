// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { ReactNode } from "react";
import { SearchIcon } from "@plane/propel/icons";
import { cn } from "@plane/utils";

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
