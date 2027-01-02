/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { cn } from "@incursion/utils";

/** A quiet section label (Pinned, Projects): small tertiary text. */
export const SIDEBAR_SECTION_LABEL = "text-12 font-medium text-tertiary";

/** The open page's row: a quiet grey fill with its icon in the accent, so the current place is findable at a glance. */
export const SIDEBAR_ACTIVE_ROW = "bg-layer-transparent-selected text-primary [&_svg]:text-accent-primary";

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
        "group relative flex h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-13 font-medium transition-colors duration-100 outline-none max-md:h-11 max-md:rounded-full max-md:px-3 max-md:[&_svg]:size-5",
        {
          [SIDEBAR_ACTIVE_ROW]: isActive,
          "text-secondary hover:bg-layer-transparent-hover hover:text-primary active:bg-layer-transparent-active":
            !isActive,
        },
        className
      )}
    >
      {children}
    </div>
  );
}
