/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { cn } from "@incursion/utils";

type TSidebarPropertyListItemProps = {
  icon: React.FC<{ className?: string }>;
  label: string;
  children: ReactNode;
  appendElement?: ReactNode;
  childrenClassName?: string;
};

export function SidebarPropertyListItem(props: TSidebarPropertyListItemProps) {
  const { icon: Icon, label, children, appendElement, childrenClassName } = props;

  // A borderless row: the label on the left in a fixed column, the value beside it.
  return (
    <div className="flex min-h-8 items-center gap-2 rounded-md px-2 transition-colors focus-within:bg-layer-1-hover hover:bg-layer-1-hover max-md:min-h-11 max-md:px-0">
      <div className="flex w-28 shrink-0 items-center gap-2 text-13 text-tertiary">
        <Icon className="size-4 shrink-0" />
        <span className="truncate">{label}</span>
        {appendElement}
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-wrap items-center gap-1 text-13",
          // The values are 24px tall on wider screens; on phones they are as tall as a finger needs.
          "max-md:[&_.h-6]:h-9",
          childrenClassName
        )}
      >
        {children}
      </div>
    </div>
  );
}
