/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane helpers
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
// components
import { DocsSidebar } from "@/components/docs/docs-sidebar";
import { SidebarWrapper } from "@/components/sidebar/sidebar-wrapper";
import { SidebarFavoritesMenu } from "@/components/workspace/sidebar/favorites/favorites-menu";
import { SidebarProjectsList } from "@/components/workspace/sidebar/projects-list";
import { SidebarFooter } from "@/components/workspace/sidebar/sidebar-footer";
import { SidebarMenuItems } from "@/components/workspace/sidebar/sidebar-menu-items";
// hooks
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import { useWorkspacePaths } from "@/hooks/use-workspace-paths";

export const AppSidebar = observer(function AppSidebar() {
  // store hooks
  const { allowPermissions } = useUserPermissions();
  const { currentWorkspace } = useWorkspace();
  const { isDocsPath } = useWorkspacePaths();

  // derived values
  const canPerformWorkspaceMemberActions = allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.WORKSPACE
  );

  // The rail picks the panel: Docs has its own; everything else under Home shares this one.
  if (isDocsPath)
    return (
      <SidebarWrapper title="Docs" footer={<SidebarFooter />}>
        <DocsSidebar />
      </SidebarWrapper>
    );

  return (
    <SidebarWrapper title={currentWorkspace?.name ?? "Projects"} footer={<SidebarFooter />}>
      {/* Main, Pinned (our favorites), Projects; Settings and invites sit in the footer. */}
      <SidebarMenuItems />
      {canPerformWorkspaceMemberActions && <SidebarFavoritesMenu />}
      <SidebarProjectsList />
    </SidebarWrapper>
  );
});
