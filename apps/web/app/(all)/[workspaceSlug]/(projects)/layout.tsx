/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { Outlet, useLocation, useParams } from "react-router";
import { WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS } from "@incursion/constants";
import { EUserWorkspaceRoles } from "@incursion/types";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { ProjectsAppPowerKProvider } from "@/components/power-k/projects-app-provider";
import { useUserPermissions } from "@/hooks/store/user";
import { ProjectAppSidebar } from "./_sidebar";
import { ExtendedProjectSidebar } from "./extended-project-sidebar";

/** Pages the menu never offers a guest; their data is refused too. */
const isForMembersOnly = (page: string) =>
  page === "portfolio" ||
  page === "drafts" ||
  WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS[page]?.access.includes(EUserWorkspaceRoles.GUEST) === false;

function WorkspaceLayout() {
  const { workspaceSlug = "" } = useParams();
  const page = useLocation().pathname.split("/")[2] ?? "";
  const { getWorkspaceRoleByWorkspaceSlug } = useUserPermissions();
  const isGuest = getWorkspaceRoleByWorkspaceSlug(workspaceSlug) === EUserWorkspaceRoles.GUEST;

  return (
    <>
      <ProjectsAppPowerKProvider />
      <div className="relative flex h-full w-full flex-col overflow-hidden">
        <div id="full-screen-portal" className="absolute inset-0 w-full" />
        <div className="relative flex size-full overflow-hidden">
          <ProjectAppSidebar />
          <ExtendedProjectSidebar />
          {/* Content sits in an inset panel on the canvas; the sidebar is flush on the canvas beside it. */}
          <main className="relative flex h-full w-full flex-col overflow-hidden bg-surface-1 md:ml-1 md:rounded-xl">
            {isGuest && isForMembersOnly(page) ? <NotAuthorizedView /> : <Outlet />}
          </main>
        </div>
      </div>
    </>
  );
}

export default observer(WorkspaceLayout);
