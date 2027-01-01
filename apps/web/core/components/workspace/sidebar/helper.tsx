/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import {
  AnalyticsIcon,
  ArchiveIcon,
  AutomationsIcon,
  BoardLayoutIcon,
  CycleIcon,
  DraftIcon,
  EpicIcon,
  HomeIcon,
  InboxIcon,
  ObjectivesIcon,
  ProjectIcon,
  ReportsIcon,
  ViewsIcon,
  YourWorkIcon,
} from "@incursion/propel/icons";
import { Building2 } from "lucide-react";
import { cn } from "@incursion/utils";

export const getSidebarNavigationItemIcon = (key: string, className: string = "") => {
  switch (key) {
    case "home":
      return <HomeIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "inbox":
      return <InboxIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "projects":
      return <ProjectIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "views":
      return <ViewsIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "active_cycles":
      return <CycleIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "analytics":
    case "portfolio":
      return <AnalyticsIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "insights":
      return <ReportsIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "epics":
      return <EpicIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "status":
      return <BoardLayoutIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "initiatives":
      return <ObjectivesIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "customers":
      return <Building2 className={cn("size-4 flex-shrink-0", className)} />;
    case "automations":
      return <AutomationsIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "your_work":
      return <YourWorkIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "drafts":
      return <DraftIcon className={cn("size-4 flex-shrink-0", className)} />;
    case "archives":
      return <ArchiveIcon className={cn("size-4 flex-shrink-0", className)} />;
  }
};
