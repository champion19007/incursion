/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react";
import { usePathname } from "next/navigation";
// plane helpers
import { useOutsideClickDetector } from "@plane/hooks";
import { ScrollArea } from "@plane/propel/scrollarea";
import { CustomizeNavigationDialog } from "@/components/navigation/customize-navigation-dialog";
import { useAppTheme } from "@/hooks/store/use-app-theme";
import useSize from "@/hooks/use-window-size";
// plane web components
import { SidebarTop } from "./sidebar-top";

type TSidebarWrapperProps = {
  title: string;
  children: React.ReactNode;
  /** Pinned below the scrolling list. */
  footer?: React.ReactNode;
};

export const SidebarWrapper = observer(function SidebarWrapper(props: TSidebarWrapperProps) {
  const { title, children, footer } = props;
  // state
  const [isCustomizeNavDialogOpen, setIsCustomizeNavDialogOpen] = useState(false);
  const { toggleSidebar, sidebarCollapsed } = useAppTheme();
  const windowSize = useSize();
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);

  useOutsideClickDetector(ref, () => {
    if (sidebarCollapsed === false && window.innerWidth < 768) {
      toggleSidebar(true);
    }
  });

  useEffect(() => {
    // Collapse, not toggle: this wrapper is mounted twice (sidebar and its peek view), and two
    // toggles in one render would reopen the sidebar.
    if (windowSize[0] < 768 && !sidebarCollapsed) toggleSidebar(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowSize]);

  // On phones it covers the page, so following a link in it closes it.
  useEffect(() => {
    if (window.innerWidth < 768) toggleSidebar(true);
  }, [pathname, toggleSidebar]);

  // Wider screens always show the sidebar, as in Linear: only phones can close it.
  useEffect(() => {
    if (windowSize[0] >= 768 && sidebarCollapsed) toggleSidebar(false);
  }, [windowSize, sidebarCollapsed, toggleSidebar]);

  return (
    <>
      <CustomizeNavigationDialog isOpen={isCustomizeNavDialogOpen} onClose={() => setIsCustomizeNavDialogOpen(false)} />
      <div ref={ref} className="flex h-full w-full animate-fade-in flex-col">
        <span className="sr-only">{title}</span>
        <SidebarTop onCustomize={() => setIsCustomizeNavDialogOpen(true)} />

        <ScrollArea
          orientation="vertical"
          scrollType="hover"
          size="sm"
          rootClassName="min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto"
          viewportClassName="flex flex-col gap-4 overflow-x-hidden h-full w-full overflow-y-auto px-3 pt-2 pb-3"
        >
          {children}
        </ScrollArea>
        {footer}
      </div>
    </>
  );
});
