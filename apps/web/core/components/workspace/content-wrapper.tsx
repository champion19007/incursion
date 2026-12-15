/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
import { Search } from "lucide-react";
import { IconButton } from "@plane/propel/icon-button";
import { PhoneTabBar } from "@/components/navigation/phone-tab-bar";
import { TopNavCreateButton } from "@/components/navigation/top-nav-create-button";
import { TopNavigationRoot } from "@/components/navigation/top-navigation-root";
import { AppSidebarToggleButton } from "@/components/sidebar/sidebar-toggle-button";
import { TutorialHost } from "@/components/tutorials/tutorial-host";
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { usePowerK } from "@/hooks/store/use-power-k";

// The frame: on wider screens one sidebar (sidebar-top.tsx) holds the workspace, search, create and
// every place, with the content in an inset card beside it; there is no top bar and no icon rail.
// Phones keep the slim top bar and the bottom tab bar.
export const WorkspaceContentWrapper = observer(function WorkspaceContentWrapper({
  children,
}: {
  children: React.ReactNode;
}) {
  const { sidebarCollapsed } = useAppTheme();
  const { togglePowerKModal } = usePowerK();

  return (
    <div className="relative flex size-full flex-col overflow-hidden bg-canvas">
      <div className="md:hidden">
        <TopNavigationRoot />
      </div>
      <div className="relative flex min-h-0 w-full flex-1 overflow-hidden">
        {/* A collapsed sidebar leaves a slim strip to open it again, search and create. */}
        {sidebarCollapsed && (
          <div className="hidden shrink-0 flex-col items-center gap-2 px-1.5 pt-2 md:flex">
            <AppSidebarToggleButton />
            <IconButton
              size="base"
              variant="ghost"
              icon={Search}
              onClick={() => togglePowerKModal(true)}
              aria-label="Search"
            />
            <TopNavCreateButton compact />
          </div>
        )}
        <div className="relative size-full flex-grow overflow-hidden pr-2 pb-2 md:pt-2 md:pr-2">{children}</div>
      </div>
      {/* Edge to edge under everything, on phones only. */}
      <PhoneTabBar />
      <TutorialHost />
    </div>
  );
});
