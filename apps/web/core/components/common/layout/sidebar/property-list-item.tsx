/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { cn } from "@plane/utils";

type TSidebarPropertyListItemProps = {
  icon: React.FC<{ className?: string }>;
  label: string;
  children: ReactNode;
  appendElement?: ReactNode;
  childrenClassName?: string;
};

export function SidebarPropertyListItem(props: TSidebarPropertyListItemProps) {
  const { icon: Icon, label, children, appendElement, childrenClassName } = props;

  // A Shortcut-style tile: icon, then a small label over the value. Tiles stack 2px apart, so a dozen
  // properties fit in one screen without scrolling.
  return (
    <div className="flex items-center gap-2.5 rounded-md border border-subtle px-2.5 py-1 transition-colors focus-within:bg-layer-1-hover hover:bg-layer-1-hover">
      <Icon className="size-4 shrink-0 text-tertiary" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-11 leading-4 text-tertiary">
          <span>{label}</span>
          {appendElement}
        </div>
        <div className={cn("-ml-2 flex flex-wrap items-center gap-1 text-13 font-bold", childrenClassName)}>
          {children}
        </div>
      </div>
    </div>
  );
}
