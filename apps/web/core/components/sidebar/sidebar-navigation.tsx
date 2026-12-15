/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { cn } from "@plane/utils";

/** A quiet section label (Pinned, Projects): muted ink text on the dark sidebar. */
export const SIDEBAR_SECTION_LABEL = "text-12 font-bold text-ink-text-muted";

/** The open page's row: a translucent white row and an orange ember marker on its left edge. */
export const SIDEBAR_ACTIVE_ROW =
  "bg-ink-active text-ink-text before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-ember";

export const SIDEBAR_SURFACE_ACTIVE_ROW =
  "bg-ember-subtle text-ember-text before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-ember";

type TSidebarNavItem = {
  className?: string;
  isActive?: boolean;
  surface?: "ink" | "surface";
  children?: React.ReactNode;
};

export function SidebarNavItem(props: TSidebarNavItem) {
  const { className, isActive, surface = "ink", children } = props;
  const activeRow = surface === "ink" ? SIDEBAR_ACTIVE_ROW : SIDEBAR_SURFACE_ACTIVE_ROW;
  const inactiveRow =
    surface === "ink"
      ? "text-ink-text hover:bg-ink-hover active:bg-ink-active"
      : "text-primary hover:bg-layer-transparent-hover active:bg-layer-transparent-active";

  return (
    <div
      className={cn(
        "group relative flex h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-[7px] text-12 font-medium outline-none",
        isActive ? activeRow : inactiveRow,
        className
      )}
    >
      {children}
    </div>
  );
}
