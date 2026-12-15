// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The top of the one sidebar, which replaced the top bar and the icon rail: workspace, search and
// create, then the places that are not a project (Home, Inbox, Docs, AI agent).

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import useSWR from "swr";
import { Bot, FileText, Home, Inbox, Search } from "lucide-react";
import { IconButton } from "@plane/propel/icon-button";
import { PreferencesIcon } from "@plane/propel/icons";
import { TopNavCreateButton } from "@/components/navigation/top-nav-create-button";
import { WorkspaceMenuRoot } from "@/components/workspace/sidebar/workspace-menu-root";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useWorkspacePaths } from "@/hooks/use-workspace-paths";
import { SidebarNavItem } from "./sidebar-navigation";
import { AppSidebarToggleButton } from "./sidebar-toggle-button";

const isMac = typeof navigator !== "undefined" && navigator.platform.toUpperCase().includes("MAC");

export const SidebarTop = observer(function SidebarTop({ onCustomize }: { onCustomize: () => void }) {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const pathname = usePathname() ?? "";
  const { togglePowerKModal } = usePowerK();
  const { isDocsPath, isAgentPath, isNotificationsPath } = useWorkspacePaths();
  const { unreadNotificationsCount, getUnreadNotificationsCount } = useWorkspaceNotifications();
  useSWR(slug ? "WORKSPACE_UNREAD_NOTIFICATION_COUNT" : null, () => getUnreadNotificationsCount(slug));
  const unread = unreadNotificationsCount.total_unread_notifications_count;

  const places = [
    { label: "Home", href: `/${slug}/`, icon: Home, isActive: pathname.replace(/\/$/, "") === `/${slug}` },
    { label: "Inbox", href: `/${slug}/notifications/`, icon: Inbox, isActive: isNotificationsPath, count: unread },
    { label: "Docs", href: `/${slug}/docs/`, icon: FileText, isActive: isDocsPath },
    { label: "AI agent", href: `/${slug}/agent/`, icon: Bot, isActive: isAgentPath },
  ];

  return (
    <div className="flex flex-col gap-2 px-3 pt-2">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <WorkspaceMenuRoot variant="top-navigation" tone="ink" />
        </div>
        <IconButton
          size="base"
          variant="ghost"
          icon={PreferencesIcon}
          onClick={onCustomize}
          aria-label="Sidebar preferences"
          className="text-ink-text-muted hover:bg-ink-hover hover:text-ink-text focus:bg-ink-active active:bg-ink-active"
        />
        <AppSidebarToggleButton className="text-ink-text-muted hover:bg-ink-hover hover:text-ink-text focus:bg-ink-active active:bg-ink-active" />
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          data-tour="search"
          onClick={() => togglePowerKModal(true)}
          className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-lg border border-ink-border bg-ink-surface px-2 text-12 text-ink-text-muted hover:bg-ink-hover hover:text-ink-text"
        >
          <Search className="size-3.5 shrink-0" />
          <span className="truncate">Search</span>
          <kbd className="font-sans ml-auto text-11 text-ink-text-muted">{isMac ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        <TopNavCreateButton compact />
      </div>
      <nav aria-label="Workspace" className="flex flex-col gap-0.5">
        {places.map(({ label, href, icon: Icon, isActive, count }) => (
          <Link key={label} href={href} aria-current={isActive ? "page" : undefined}>
            <SidebarNavItem isActive={isActive}>
              <span className="flex items-center gap-1.5">
                <Icon className="size-4 shrink-0" />
                {label}
              </span>
              {!!count && (
                <span className="min-w-4 rounded-full bg-ember px-1 text-center text-10 leading-4 text-white">
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </SidebarNavItem>
          </Link>
        ))}
      </nav>
    </div>
  );
});
