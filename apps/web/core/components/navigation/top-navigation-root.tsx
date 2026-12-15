/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import useSWR from "swr";
import { Bell } from "lucide-react";
import { PlaneLogo } from "@plane/propel/icons";
import { cn } from "@plane/utils";
import { TopNavPowerK } from "@/components/navigation";
import { HelpMenuRoot } from "@/components/workspace/sidebar/help-section/root";
import { AccountMenu } from "@/components/workspace/sidebar/sidebar-footer";
import { WorkspaceMenuRoot } from "@/components/workspace/sidebar/workspace-menu-root";
import { AppSidebarToggleButton } from "@/components/sidebar/sidebar-toggle-button";
import { WhatsNewButton } from "@/components/whats-new/whats-new-button";
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useAppRailPreferences } from "@/hooks/use-navigation-preferences";
// local imports
import { ActivityFeedButton } from "./activity-feed";
import { TopNavCreateButton } from "./top-nav-create-button";

const isMac = typeof navigator !== "undefined" && navigator.platform.toUpperCase().includes("MAC");

export const TopNavigationRoot = observer(function TopNavigationRoot() {
  const { workspaceSlug } = useParams();
  const pathname = usePathname();

  const { unreadNotificationsCount, getUnreadNotificationsCount } = useWorkspaceNotifications();
  const { togglePowerKModal } = usePowerK();
  const { preferences } = useAppRailPreferences();
  const { sidebarCollapsed } = useAppTheme();

  const showLabel = preferences.displayMode === "icon_with_label";

  // Fetch notification count
  useSWR(
    workspaceSlug ? "WORKSPACE_UNREAD_NOTIFICATION_COUNT" : null,
    workspaceSlug ? () => getUnreadNotificationsCount(workspaceSlug.toString()) : null
  );
  // Same count as the sidebar's Inbox (InboxUnread in sidebar-menu-items.tsx).
  const unread = unreadNotificationsCount.total_unread_notifications_count;

  return (
    <div
      // 48px bar; the left part is exactly the sidebar's width so the content row starts under Create.
      className={cn("z-[27] flex h-12 w-full shrink-0 items-center gap-2 bg-canvas pr-2 pl-1 md:pr-4", {
        "md:pl-1": showLabel,
      })}
    >
      <Link
        href={`/${workspaceSlug?.toString() ?? ""}/`}
        aria-label="Incursion home"
        className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-layer-transparent-hover"
      >
        <PlaneLogo width="20" height="20" aria-hidden="true" />
      </Link>
      {/* Reopens a collapsed sidebar; on every page, since the top bar is. */}
      {sidebarCollapsed && <AppSidebarToggleButton />}
      {/* Workspace Menu */}
      <div className="flex min-w-0 shrink md:w-[195px] md:shrink-0">
        <WorkspaceMenuRoot variant="top-navigation" />
      </div>
      <TopNavCreateButton />
      {/* Search: a wide field on desktop (opens Power-K; "/" opens it too). Phones search from the tab bar. */}
      <div data-tour="search" className="hidden min-w-0 flex-1 items-center gap-1.5 md:flex md:max-w-[440px]">
        <TopNavPowerK />
        <button
          type="button"
          onClick={() => togglePowerKModal(true)}
          className="h-[30px] shrink-0 rounded-lg border border-subtle bg-surface-1 px-2 text-12 font-medium text-tertiary hover:text-secondary"
          aria-label="Open command palette"
        >
          {isMac ? "⌘K" : "Ctrl K"}
        </button>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Link
          href={`/${workspaceSlug?.toString()}/notifications/`}
          data-tour="inbox"
          aria-label={unread ? `Inbox, ${unread} unread` : "Inbox"}
          className={cn(
            "relative hidden h-[30px] items-center gap-1.5 rounded-lg border border-subtle bg-surface-1 px-2 text-12 font-semibold text-primary hover:bg-layer-1-hover md:flex",
            { "bg-layer-1": pathname?.includes("/notifications/") }
          )}
        >
          <Bell className="size-4 text-tertiary" />
          <span>Inbox</span>
          {unread > 0 && (
            <span className="min-w-4 rounded-full bg-accent-primary px-1 text-center text-10 leading-4 font-medium text-on-accent">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Link>
        <div className="hidden md:block">
          <WhatsNewButton />
        </div>
        <div className="hidden md:block">
          <HelpMenuRoot />
        </div>
        <ActivityFeedButton />
        {/* On wider screens the account menu sits at the foot of the sidebar. */}
        <div className="md:hidden">
          <AccountMenu variant="avatar" />
        </div>
      </div>
    </div>
  );
});
