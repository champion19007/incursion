/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactDOM from "react-dom";
// hooks
import { usePlatformOS } from "../../hooks/use-platform-os";
// components
import { ContextMenuItem } from "./item";

export type TContextMenuItem = {
  key: string;
  customContent?: React.ReactNode;
  title?: string;
  description?: string;
  icon?: React.FC<any>;
  action: () => void;
  shouldRender?: boolean;
  closeOnClick?: boolean;
  disabled?: boolean;
  className?: string;
  iconClassName?: string;
  nestedMenuItems?: TContextMenuItem[];
};

// Portal component for nested menus
interface PortalProps {
  children: React.ReactNode;
  container?: Element | null;
}

export function Portal({ children, container }: PortalProps) {
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a portal needs the page to be there first
    setMounted(true);
    return () => setMounted(false);
  }, []);

  if (!mounted) {
    return null;
  }

  const targetContainer = container || document.body;
  return ReactDOM.createPortal(children, targetContainer);
}

// Context for managing nested menus
export const ContextMenuContext = React.createContext<{
  closeAllSubmenus: () => void;
  registerSubmenu: (closeSubmenu: () => void) => () => void;
  portalContainer?: Element | null;
} | null>(null);

type ContextMenuProps = {
  parentRef: React.RefObject<HTMLElement>;
  items: TContextMenuItem[];
  portalContainer?: Element | null;
};

type OpenMenuProps = Omit<ContextMenuProps, "parentRef"> & {
  /** Where the pointer was. */
  point: { x: number; y: number };
  onClose: () => void;
};

/** The menu itself; it only exists while it is open, as every row of a list has one. */
function OpenMenu({ items, portalContainer, point, onClose }: OpenMenuProps) {
  const [position, setPosition] = useState(point);
  const [activeItemIndex, setActiveItemIndex] = useState<number>(0);
  // refs
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const submenuClosersRef = useRef<Set<() => void>>(new Set());
  // derived values
  const renderedItems = items.filter((item) => item.shouldRender !== false);

  const closeAllSubmenus = React.useCallback(() => {
    submenuClosersRef.current.forEach((closeSubmenu) => closeSubmenu());
  }, []);

  const registerSubmenu = React.useCallback((closeSubmenu: () => void) => {
    submenuClosersRef.current.add(closeSubmenu);
    return () => {
      submenuClosersRef.current.delete(closeSubmenu);
    };
  }, []);

  // Open towards the side of the pointer that has room.
  useLayoutEffect(() => {
    const menu = contextMenuRef.current;
    if (!menu) return;
    setPosition({
      x: point.x + menu.clientWidth > window.innerWidth ? point.x - menu.clientWidth : point.x,
      y: point.y + menu.clientHeight > window.innerHeight ? Math.max(0, point.y - menu.clientHeight) : point.y,
    });
  }, [point]);

  // keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveItemIndex((prev) => (prev + 1) % renderedItems.length);
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveItemIndex((prev) => (prev - 1 + renderedItems.length) % renderedItems.length);
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const item = renderedItems[activeItemIndex];
        if (item && !item.disabled) {
          item.action();
          if (item.closeOnClick !== false) onClose();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeItemIndex, onClose, renderedItems]);

  // A press outside the menu and its submenus closes it.
  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-context-submenu="true"]') || contextMenuRef.current?.contains(target)) return;
      onClose();
    };

    // The capture phase, to hear of it before other handlers do.
    document.addEventListener("mousedown", handleDocumentClick, true);
    return () => document.removeEventListener("mousedown", handleDocumentClick, true);
  }, [onClose]);

  return (
    <div className="fixed top-0 left-0 z-30 h-screen w-screen cursor-default">
      <div
        ref={contextMenuRef}
        className="vertical-scrollbar fixed scrollbar-sm max-h-72 min-w-[12rem] overflow-y-scroll rounded-md border-[0.5px] border-subtle-1 bg-surface-1 px-2 py-2.5"
        style={{
          top: position.y,
          left: position.x,
        }}
        data-context-menu="true"
      >
        {/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- it only exists while the menu is open */}
        <ContextMenuContext.Provider value={{ closeAllSubmenus, registerSubmenu, portalContainer }}>
          {renderedItems.map((item, index) => (
            <ContextMenuItem
              key={item.key}
              handleActiveItem={() => setActiveItemIndex(index)}
              handleClose={onClose}
              isActive={index === activeItemIndex}
              item={item}
            />
          ))}
        </ContextMenuContext.Provider>
      </div>
    </div>
  );
}

/** Opens the menu when the parent is right-clicked. */
function ContextMenuWithoutPortal({ parentRef, ...menu }: ContextMenuProps) {
  const [point, setPoint] = useState<OpenMenuProps["point"] | null>(null);
  const { isMobile } = usePlatformOS();
  const close = React.useCallback(() => setPoint(null), []);

  useEffect(() => {
    const parentElement = parentRef.current;
    if (!parentElement || isMobile) return;

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setPoint({ x: e.pageX, y: e.pageY });
    };

    parentElement.addEventListener("contextmenu", handleContextMenu);
    return () => parentElement.removeEventListener("contextmenu", handleContextMenu);
  }, [isMobile, parentRef]);

  return point && <OpenMenu {...menu} point={point} onClose={close} />;
}

export function ContextMenu(props: ContextMenuProps) {
  let contextMenu = <ContextMenuWithoutPortal {...props} />;
  const portal = document.querySelector("#context-menu-portal");
  if (portal) contextMenu = ReactDOM.createPortal(contextMenu, portal);
  return contextMenu;
}
