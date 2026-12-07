// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The field column used by every create form (work item, module, cycle, page, view): stacked tiles,
// each a small label over its value, grouped into clusters. Put an existing dropdown (state,
// assignees, dates...) inside a tile as its value; give that dropdown a borderless, full-width button.

import type { ReactNode } from "react";
import { cn } from "@plane/utils";

type TFieldTileProps = {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
};

/** One field: icon, a small label, and the value (usually a dropdown) below it. */
export function FieldTile({ label, icon, children, className }: TFieldTileProps) {
  return (
    <div
      className={cn(
        "flex min-h-10 items-center gap-2.5 rounded-md border border-subtle bg-surface-1 px-2.5 py-1 transition-colors focus-within:bg-layer-1-hover hover:bg-layer-1-hover",
        className
      )}
    >
      {icon && <span className="flex size-4 shrink-0 items-center justify-center text-tertiary">{icon}</span>}
      <div className="min-w-0 flex-1">
        <div className="text-11 leading-4 font-medium text-tertiary">{label}</div>
        <div className="truncate text-12 font-bold text-primary">{children}</div>
      </div>
    </div>
  );
}

/** A cluster of separately bordered tiles, 2px apart. */
export function FieldTileGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-0.5", className)}>{children}</div>;
}

/** The whole right-hand column: groups stacked with a gap. */
export function FieldColumn({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex w-full flex-col gap-3 md:w-64 md:shrink-0", className)}>{children}</div>;
}
