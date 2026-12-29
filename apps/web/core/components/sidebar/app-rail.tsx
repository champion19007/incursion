// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The rail: a slim column of icons at the far left on wider screens, as in Linear. It holds the logo and
// the places that are not a project; the sidebar panel beside it holds the workspace and projects.

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import useSWR from "swr";
import {
  AgentIcon,
  DocsIcon,
  HomeIcon,
  InboxIcon,
  IncursionLogo,
  PreferencesIcon,
  ReviewsIcon,
  SearchIcon,
} from "@plane/propel/icons";
import { Tooltip } from "@plane/propel/tooltip";
import { cn } from "@plane/utils";
import { CustomizeNavigationDialog } from "@/components/navigation/customize-navigation-dialog";
import { UnreadBadge } from "@/components/navigation/unread-badge";
import { WhatsNewButton } from "@/components/whats-new/whats-new-button";
import { HelpMenuRoot } from "@/components/workspace/sidebar/help-section/root";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useWorkspacePaths } from "@/hooks/use-workspace-paths";

const RAIL_BUTTON =
  "relative grid size-9 place-items-center rounded-lg text-tertiary transition-colors duration-100 hover:bg-layer-transparent-hover hover:text-primary";

export const AppRail = observer(function AppRail() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const pathname = usePathname() ?? "";
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const { togglePowerKModal } = usePowerK();
  const { isDocsPath, isAgentPath, isNotificationsPath, isReviewsPath } = useWorkspacePaths();
  const { unreadNotificationsCount, getUnreadNotificationsCount } = useWorkspaceNotifications();
  useSWR(slug ? "WORKSPACE_UNREAD_NOTIFICATION_COUNT" : null, () => getUnreadNotificationsCount(slug));
  const unread = unreadNotificationsCount.new_unread_notifications_count;

  const places = [
    { label: "Home", href: `/${slug}/`, icon: HomeIcon, isActive: pathname.replace(/\/$/, "") === `/${slug}` },
    {
      label: unread ? `Inbox, ${unread} new` : "Inbox",
      href: `/${slug}/notifications/`,
      icon: InboxIcon,
      isActive: isNotificationsPath,
      count: unread,
    },
    { label: "Reviews", href: `/${slug}/reviews/`, icon: ReviewsIcon, isActive: isReviewsPath },
    { label: "Docs", href: `/${slug}/docs/`, icon: DocsIcon, isActive: isDocsPath },
    { label: "AI agent", href: `/${slug}/agent/`, icon: AgentIcon, isActive: isAgentPath },
  ];

  return (
    <nav aria-label="Places" className="hidden w-[52px] shrink-0 flex-col items-center gap-1 pt-2 pb-3 md:flex">
      <Link
        href={`/${slug}/`}
        aria-label="Incursion home"
        className="mb-2 grid size-9 place-items-center rounded-lg hover:bg-layer-transparent-hover"
      >
        <IncursionLogo width="22" height="22" aria-hidden="true" />
      </Link>
      <div data-tour="places" className="flex flex-col gap-1">
        {places.map(({ label, href, icon: Icon, isActive, count = 0 }) => (
          <Tooltip key={href} tooltipContent={label} position="right">
            <Link
              href={href}
              aria-label={label}
              aria-current={isActive ? "page" : undefined}
              className={cn(RAIL_BUTTON, isActive && "bg-layer-transparent-selected text-primary")}
            >
              <Icon className="size-[18px]" />
              <UnreadBadge count={count} className="ring-canvas absolute top-0.5 right-0.5 ring-2" />
            </Link>
          </Tooltip>
        ))}
      </div>
      <Tooltip tooltipContent="Search" position="right">
        <button
          type="button"
          data-tour="search"
          aria-label="Search"
          onClick={() => togglePowerKModal(true)}
          className={RAIL_BUTTON}
        >
          <SearchIcon className="size-[18px]" />
        </button>
      </Tooltip>
      <div className="mt-auto flex flex-col items-center gap-1">
        <WhatsNewButton className={RAIL_BUTTON} panelClassName="absolute bottom-0 left-full ml-2 w-96" />
        <HelpMenuRoot className={RAIL_BUTTON} placement="right-end" />
        <Tooltip tooltipContent="Sidebar preferences" position="right">
          <button
            type="button"
            aria-label="Sidebar preferences"
            onClick={() => setIsCustomizeOpen(true)}
            className={RAIL_BUTTON}
          >
            <PreferencesIcon className="size-4" />
          </button>
        </Tooltip>
      </div>
      <CustomizeNavigationDialog isOpen={isCustomizeOpen} onClose={() => setIsCustomizeOpen(false)} />
    </nav>
  );
});
