/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Outlet } from "react-router";
import { ProjectsAppPowerKProvider } from "@/components/power-k/projects-app-provider";
import { SettingsMobileNav } from "@/components/settings/mobile/nav";
import { WorkspaceSettingsSidebarRoot } from "@/components/settings/workspace/sidebar";

// In Settings the settings menu takes the place of the icon rail and the app sidebar, as in Linear.
export default function SettingsLayout() {
  return (
    <>
      <ProjectsAppPowerKProvider />
      <div className="relative flex size-full overflow-hidden">
        <WorkspaceSettingsSidebarRoot className="max-md:hidden" />
        <main className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-surface-1 md:rounded-xl">
          <SettingsMobileNav />
          <Outlet />
        </main>
      </div>
    </>
  );
}
