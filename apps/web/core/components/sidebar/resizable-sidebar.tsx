/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { SIDEBAR_WIDTH } from "@incursion/constants";
import { useLocalStorage, usePlatformOS } from "@incursion/hooks";
import { cn } from "@incursion/utils";

const MIN_WIDTH = SIDEBAR_WIDTH;
const MAX_WIDTH = 350;

type Props = {
  /** Phones only: wider screens always show the sidebar. */
  isCollapsed?: boolean;
  children: ReactNode;
};

/** The app's sidebar: its width can be dragged, and on phones it slides over the page. */
export function ResizableSidebar({ isCollapsed = false, children }: Props) {
  const { storedValue, setValue } = useLocalStorage("sidebarWidth:v2", SIDEBAR_WIDTH);
  const [width, setWidth] = useState<number>(storedValue ?? SIDEBAR_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  // The pointer's place minus the width, from where the drag began.
  const offset = useRef(0);
  const { isMobile } = usePlatformOS();

  const stopResizing = () => {
    if (!isResizing) return;
    setIsResizing(false);
    setValue(width);
  };

  return (
    <>
      {/* On phones the sidebar slides over the whole page; a tap beside it closes it (SidebarWrapper). */}
      {!isCollapsed && <div className="fixed inset-0 z-40 bg-backdrop md:hidden" />}
      <aside
        id="main-sidebar"
        aria-label="Main sidebar"
        className={cn(
          "z-20 h-full shrink-0 bg-canvas max-md:border-r max-md:border-subtle",
          !isResizing && "transition-all duration-150 ease-in-out",
          // "invisible" also takes a closed sidebar out of the Tab order and away from screen readers.
          // The open one keeps its zero shift: menus inside are placed from its corner.
          isCollapsed ? "invisible -translate-x-full opacity-0" : "translate-x-0",
          // Overlay the page on any narrow window, not only on touch devices.
          !isCollapsed && "max-md:!w-[300px] max-md:!max-w-[85vw]",
          "max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)]"
        )}
        style={{ width: isCollapsed ? 0 : width }}
        data-prevent-outside-click={isMobile}
      >
        <div className="group/sidebar relative flex h-full w-full flex-col overflow-hidden pt-1">
          {children}
          {/* Drag to resize. For the mouse only. */}
          <div
            className={cn(
              "absolute top-0 right-0 z-20 h-full w-1 cursor-ew-resize touch-none transition-all duration-200 max-md:hidden",
              isResizing ? "w-1.5 bg-layer-1" : "hover:bg-surface-2"
            )}
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              offset.current = event.clientX - width;
              setIsResizing(true);
            }}
            onPointerMove={(event) => {
              if (isResizing) setWidth(Math.min(Math.max(event.clientX - offset.current, MIN_WIDTH), MAX_WIDTH));
            }}
            onPointerUp={stopResizing}
            onPointerCancel={stopResizing}
          />
        </div>
      </aside>
    </>
  );
}
