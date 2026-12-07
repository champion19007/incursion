/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { cn } from "@plane/utils";

/** A quiet section label (Pinned, Projects): small tertiary text. */
export const SIDEBAR_SECTION_LABEL = "text-12 font-bold text-tertiary";

/** The open page's row: a light blue fill and an orange marker on its left edge, the logo's colours. */
export const SIDEBAR_ACTIVE_ROW =
  "bg-accent-subtle text-accent-primary before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-[#f97316]";

type TSidebarNavItem = {
  className?: string;
  isActive?: boolean;
  children?: React.ReactNode;
};

export function SidebarNavItem(props: TSidebarNavItem) {
  const { className, isActive, children } = props;
  return (
    <div
      className={cn(
        "group relative flex h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-[7px] text-12 font-medium outline-none",
        {
          [SIDEBAR_ACTIVE_ROW]: isActive,
          "text-primary hover:bg-layer-transparent-hover active:bg-layer-transparent-active": !isActive,
        },
        className
      )}
    >
      {children}
    </div>
  );
}
