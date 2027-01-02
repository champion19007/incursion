/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { SIDEBAR_WIDTH } from "@incursion/constants";
import { useLocalStorage } from "@incursion/hooks";
import { cn } from "@incursion/utils";

const MIN_WIDTH = SIDEBAR_WIDTH;
const MAX_WIDTH = 350;

/** The app's sidebar on wider screens: its width can be dragged. */
export function ResizableSidebar({ children }: { children: ReactNode }) {
  const { storedValue, setValue } = useLocalStorage("sidebarWidth:v2", SIDEBAR_WIDTH);
  const [width, setWidth] = useState<number>(storedValue ?? SIDEBAR_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  // The pointer's place minus the width, from where the drag began.
  const offset = useRef(0);

  const stopResizing = () => {
    if (!isResizing) return;
    setIsResizing(false);
    setValue(width);
  };

  return (
    <aside
      id="main-sidebar"
      aria-label="Main sidebar"
      className={cn(
        // Its zero shift stays: menus inside are placed from its corner.
        "z-20 h-full shrink-0 translate-x-0 bg-canvas",
        !isResizing && "transition-all duration-150 ease-in-out"
      )}
      style={{ width }}
    >
      <div className="group/sidebar relative flex h-full w-full flex-col overflow-hidden pt-1">
        {children}
        {/* Drag to resize. For the mouse only. */}
        <div
          className={cn(
            "absolute top-0 right-0 z-20 h-full w-1 cursor-ew-resize touch-none transition-all duration-200",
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
  );
}
