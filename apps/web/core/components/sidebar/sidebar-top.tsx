// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The top of the sidebar panel: the workspace menu and its actions. On wider screens the rail
// (app-rail.tsx) holds the logo, search and the places (Home is in both); phones have no rail, so they
// keep them all here.

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import useSWR from "swr";
import { PanelLeft } from "lucide-react";
import { IconButton } from "@incursion/propel/icon-button";
import {
  AgentIcon,
  DocsIcon,
  HomeIcon,
  InboxIcon,
  PreferencesIcon,
  ReviewsIcon,
  SearchIcon,
} from "@incursion/propel/icons";
import { TopNavCreateButton } from "@/components/navigation/top-nav-create-button";
import { WorkspaceMenuRoot } from "@/components/workspace/sidebar/workspace-menu-root";
import { UnreadBadge } from "@/components/navigation/unread-badge";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useWorkspacePaths } from "@/hooks/use-workspace-paths";
import { SidebarNavItem } from "./sidebar-navigation";

const isMac = typeof navigator !== "undefined" && navigator.platform.toUpperCase().includes("MAC");

export const SidebarTop = observer(function SidebarTop({ onCustomize }: { onCustomize: () => void }) {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const pathname = usePathname() ?? "";
  const { togglePowerKModal } = usePowerK();
  const { toggleSidebar } = useAppTheme();
  const { isDocsPath, isAgentPath, isNotificationsPath, isReviewsPath } = useWorkspacePaths();
  const { unreadNotificationsCount, getUnreadNotificationsCount } = useWorkspaceNotifications();
  useSWR(slug ? "WORKSPACE_UNREAD_NOTIFICATION_COUNT" : null, () => getUnreadNotificationsCount(slug));
  const unread = unreadNotificationsCount.new_unread_notifications_count;

  const places = [
    { label: "Home", href: `/${slug}/`, icon: HomeIcon, isActive: pathname.replace(/\/$/, "") === `/${slug}` },
    { label: "Inbox", href: `/${slug}/notifications/`, icon: InboxIcon, isActive: isNotificationsPath, count: unread },
    { label: "Reviews", href: `/${slug}/reviews/`, icon: ReviewsIcon, isActive: isReviewsPath },
    { label: "Docs", href: `/${slug}/docs/`, icon: DocsIcon, isActive: isDocsPath },
    { label: "AI agent", href: `/${slug}/agent/`, icon: AgentIcon, isActive: isAgentPath },
  ];

  return (
    <div className="flex flex-col gap-2 px-3 pt-2">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <WorkspaceMenuRoot />
        </div>
        {/* On wider screens these two sit at the foot of the rail. */}
        <span className="flex items-center gap-1 md:hidden">
          <IconButton
            size="base"
            variant="ghost"
            icon={PreferencesIcon}
            onClick={onCustomize}
            aria-label="Sidebar preferences"
          />
          <IconButton
            size="base"
            variant="ghost"
            icon={PanelLeft}
            onClick={() => toggleSidebar(true)}
            aria-label="Close menu"
          />
        </span>
      </div>
      <TopNavCreateButton variant="compact" />
      <div className="flex items-center gap-1.5 md:hidden">
        <button
          type="button"
          data-tour="search"
          onClick={() => togglePowerKModal(true)}
          className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-lg border border-subtle bg-layer-1 px-2 text-12 text-tertiary hover:text-secondary max-md:h-10"
        >
          <SearchIcon className="size-3.5 shrink-0" />
          <span className="truncate">Search</span>
          <kbd className="font-sans ml-auto text-11 max-md:hidden">{isMac ? "⌘K" : "Ctrl K"}</kbd>
        </button>
      </div>
      <nav aria-label="Workspace" className="flex flex-col gap-0.5">
        {places.map(({ label, href, icon: Icon, isActive, count }) => (
          // Home stays in the panel on every screen, under the workspace; the rest are on the rail there.
          <Link
            key={label}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={label === "Home" ? undefined : "md:hidden"}
          >
            <SidebarNavItem isActive={isActive}>
              <span className="flex items-center gap-1.5">
                <Icon className="size-4 shrink-0" />
                {label}
              </span>
              <UnreadBadge count={count ?? 0} />
            </SidebarNavItem>
          </Link>
        ))}
      </nav>
    </div>
  );
});
