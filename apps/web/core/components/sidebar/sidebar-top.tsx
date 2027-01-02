// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The top of the sidebar panel: the workspace menu and its actions. On wider screens the rail
// (app-rail.tsx) holds the logo, search and the places (Home is in both); phones have no rail, so their
// menu (phone-tab-bar.tsx) keeps the places here, and search in the footer.

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import useSWR from "swr";
import { IconButton } from "@incursion/propel/icon-button";
import {
  AgentIcon,
  DocsIcon,
  HomeIcon,
  InboxIcon,
  PreferencesIcon,
  ProjectIcon,
  ReviewsIcon,
} from "@incursion/propel/icons";
import { TopNavCreateButton } from "@/components/navigation/top-nav-create-button";
import { WorkspaceMenuRoot } from "@/components/workspace/sidebar/workspace-menu-root";
import { UnreadBadge } from "@/components/navigation/unread-badge";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { useWorkspacePaths } from "@/hooks/use-workspace-paths";
import { SidebarNavItem } from "./sidebar-navigation";

export const SidebarTop = observer(function SidebarTop({ onCustomize }: { onCustomize: () => void }) {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const pathname = usePathname() ?? "";
  const { isDocsPath, isAgentPath, isNotificationsPath, isReviewsPath } = useWorkspacePaths();
  const { unreadNotificationsCount, getUnreadNotificationsCount } = useWorkspaceNotifications();
  useSWR(slug ? "WORKSPACE_UNREAD_NOTIFICATION_COUNT" : null, () => getUnreadNotificationsCount(slug));
  const unread = unreadNotificationsCount.new_unread_notifications_count;

  const places = [
    { label: "Home", href: `/${slug}/`, icon: HomeIcon, isActive: pathname.replace(/\/$/, "") === `/${slug}` },
    { label: "Inbox", href: `/${slug}/notifications/`, icon: InboxIcon, isActive: isNotificationsPath, count: unread },
    {
      label: "Projects",
      href: `/${slug}/projects/`,
      icon: ProjectIcon,
      isActive: pathname.replace(/\/$/, "") === `/${slug}/projects`,
    },
    { label: "Reviews", href: `/${slug}/reviews/`, icon: ReviewsIcon, isActive: isReviewsPath },
    { label: "Docs", href: `/${slug}/docs/`, icon: DocsIcon, isActive: isDocsPath },
    { label: "AI agent", href: `/${slug}/agent/`, icon: AgentIcon, isActive: isAgentPath },
  ];

  return (
    <div className="flex flex-col gap-2 px-3 pt-2 max-md:pt-5">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <WorkspaceMenuRoot />
        </div>
        {/* On wider screens this sits at the foot of the rail. */}
        <span className="md:hidden">
          <IconButton
            size="base"
            variant="ghost"
            icon={PreferencesIcon}
            onClick={onCustomize}
            aria-label="Customize menu"
          />
        </span>
      </div>
      {/* Phones have the round button beside the bar. */}
      <div className="max-md:hidden">
        <TopNavCreateButton variant="compact" />
      </div>
      <nav aria-label="Workspace" className="flex flex-col gap-0.5 max-md:grid max-md:grid-cols-2">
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
