// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The field column used by every create form (work item, module, cycle, page, view): grouped cards,
// one row per field with the label on the left and the value on the right. Put an existing dropdown
// (state, assignees, dates...) in a row as its value; give that dropdown a borderless, full-width button.

import type { ReactNode } from "react";
import { cn } from "@plane/utils";

type TFieldTileProps = {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
};

/** One field: icon and label on the left, the value (usually a dropdown) on the right. */
export function FieldTile({ label, icon, children, className }: TFieldTileProps) {
  return (
    <div
      className={cn(
        "flex min-h-9 items-center gap-2 rounded-lg px-2.5 transition-colors focus-within:bg-layer-1-hover hover:bg-layer-1-hover",
        className
      )}
    >
      <div className="flex w-24 shrink-0 items-center gap-2 text-12 text-tertiary">
        {icon && <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>}
        <span className="truncate">{label}</span>
      </div>
      <div className="min-w-0 flex-1 truncate text-12 font-medium text-primary">{children}</div>
    </div>
  );
}

/** A group of related fields; groups are told apart by a gap, not boxes. */
export function FieldTileGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col", className)}>{children}</div>;
}

/** The whole right-hand column: one tinted panel, groups stacked with a gap. */
export function FieldColumn({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex w-full flex-col gap-2 rounded-[14px] border border-subtle bg-surface-2 p-2 md:w-64 md:shrink-0",
        className
      )}
    >
      {children}
    </div>
  );
}
