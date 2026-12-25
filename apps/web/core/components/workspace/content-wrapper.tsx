/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useEffect } from "react";
import { observer } from "mobx-react";
import { usePathname } from "next/navigation";
import { FeedbackModal } from "@/components/feedback/feedback-modal";
import { PhoneTabBar } from "@/components/navigation/phone-tab-bar";
import { showsPhoneCreate, showsWorkspaceBar } from "@/components/navigation/phone-tabs";
import { TopNavCreateButton } from "@/components/navigation/top-nav-create-button";
import { TopNavigationRoot } from "@/components/navigation/top-navigation-root";
import { AppRail } from "@/components/sidebar/app-rail";
import { TutorialHost } from "@/components/tutorials/tutorial-host";
import { saveLastAppPath } from "@/helpers/last-app-path";
import { useWorkspacePaths } from "@/hooks/use-workspace-paths";

// The frame, as in Linear: on wider screens a slim icon rail (app-rail.tsx), the sidebar panel beside it
// and the content in an inset card. Phones get the content edge to edge over a bottom tab bar, a round
// create button above it, and the workspace bar on Home and the few pages that have no title bar of their own.
export const WorkspaceContentWrapper = observer(function WorkspaceContentWrapper({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const { isSettingsPath } = useWorkspacePaths();

  useEffect(() => {
    if (!isSettingsPath) saveLastAppPath(pathname + window.location.search);
  }, [isSettingsPath, pathname]);

  return (
    <div className="relative flex size-full flex-col overflow-hidden bg-canvas">
      {showsWorkspaceBar(pathname) && (
        <div className="md:hidden">
          <TopNavigationRoot />
        </div>
      )}
      <div className="relative flex min-h-0 w-full flex-1 overflow-hidden">
        {/* Settings has one menu of its own. */}
        {!isSettingsPath && <AppRail />}
        <div className="relative size-full flex-grow overflow-hidden md:pt-2 md:pr-2 md:pb-2">{children}</div>
        {showsPhoneCreate(pathname) && <TopNavCreateButton variant="round" />}
      </div>
      {/* Edge to edge under everything, on phones only. */}
      <PhoneTabBar />
      <TutorialHost />
      {/* Once: the Help menu is in two bars, and Ctrl+K opens this from any page. */}
      <FeedbackModal />
    </div>
  );
});
