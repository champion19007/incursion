/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Outlet } from "react-router";
import { ProjectsAppPowerKProvider } from "@/components/power-k/projects-app-provider";
import { ProjectAppSidebar } from "../(projects)/_sidebar";

// Settings keeps the app sidebar, like every other page; the settings menu lives inside the content card.
export default function SettingsLayout() {
  return (
    <>
      <ProjectsAppPowerKProvider />
      <div className="relative flex size-full overflow-hidden">
        <ProjectAppSidebar />
        <main className="relative flex h-full w-full flex-col overflow-hidden bg-surface-1 md:ml-1 md:rounded-xl">
          <Outlet />
        </main>
      </div>
    </>
  );
}
