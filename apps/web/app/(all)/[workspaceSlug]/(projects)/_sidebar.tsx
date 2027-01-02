/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// components
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import { ResizableSidebar } from "@/components/sidebar/resizable-sidebar";
// hooks
import { useIsPhone } from "@/hooks/use-is-phone";
// local imports
import { ExtendedAppSidebar } from "./extended-sidebar";

/** Wider screens only: phones have it in the bottom bar's menu (phone-tab-bar.tsx). */
export const ProjectAppSidebar = observer(function ProjectAppSidebar() {
  if (useIsPhone()) return null;

  return (
    <>
      <ResizableSidebar>
        <AppSidebar />
      </ResizableSidebar>
      <ExtendedAppSidebar />
    </>
  );
});
