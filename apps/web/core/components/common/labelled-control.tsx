// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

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
    <div className={cn("flex items-center", className)} role="group" aria-label={label}>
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
    <div className="flex h-[30px] w-40 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 text-placeholder focus-within:border-strong md:w-56">
      <SearchIcon className="size-3.5 shrink-0" />
      <input
        className="w-full border-none bg-transparent text-13 text-primary placeholder:text-placeholder focus:outline-none"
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
