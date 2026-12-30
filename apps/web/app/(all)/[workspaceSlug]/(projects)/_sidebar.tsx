/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// components
import { ResizableSidebar } from "@/components/sidebar/resizable-sidebar";
// hooks
import { useAppTheme } from "@/hooks/store/use-app-theme";
// local imports
import { ExtendedAppSidebar } from "./extended-sidebar";
import { AppSidebar } from "./sidebar";

export const ProjectAppSidebar = observer(function ProjectAppSidebar() {
  const { sidebarCollapsed } = useAppTheme();

  return (
    <>
      <ResizableSidebar isCollapsed={sidebarCollapsed}>
        <AppSidebar />
      </ResizableSidebar>
      <ExtendedAppSidebar />
    </>
  );
});
