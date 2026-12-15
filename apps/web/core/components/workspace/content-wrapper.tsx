/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
import { PhoneTabBar } from "@/components/navigation/phone-tab-bar";
import { TopNavigationRoot } from "@/components/navigation/top-navigation-root";
import { AppRail } from "@/components/sidebar/app-rail";
import { TutorialHost } from "@/components/tutorials/tutorial-host";

// The frame, as in Linear: on wider screens a slim icon rail (app-rail.tsx), the sidebar panel beside it
// and the content in an inset card. Phones keep the slim top bar and the bottom tab bar.
export const WorkspaceContentWrapper = observer(function WorkspaceContentWrapper({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex size-full flex-col overflow-hidden bg-canvas">
      <div className="md:hidden">
        <TopNavigationRoot />
      </div>
      <div className="relative flex min-h-0 w-full flex-1 overflow-hidden">
        <AppRail />
        <div className="relative size-full flex-grow overflow-hidden pr-2 pb-2 md:pt-2 md:pr-2">{children}</div>
      </div>
      {/* Edge to edge under everything, on phones only. */}
      <PhoneTabBar />
      <TutorialHost />
    </div>
  );
});
