/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useMemo, useState } from "react";
import { sortBy } from "lodash-es";
import { observer } from "mobx-react";
import { Ellipsis } from "lucide-react";
import {
  WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS,
  WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS_LINKS,
} from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { cn } from "@incursion/utils";
// components
import { SidebarNavItem } from "@/components/sidebar/sidebar-navigation";
// store hooks
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { useIsPhone } from "@/hooks/use-is-phone";
import {
  usePersonalNavigationPreferences,
  useWorkspaceNavigationItems,
  useWorkspaceNavigationPreferences,
} from "@/hooks/use-navigation-preferences";
import { SidebarItemBase } from "./sidebar-item";
import { isViewsActive } from "./sidebar-sections";

export const SidebarMenuItems = observer(function SidebarMenuItems() {
  // store hooks
  const { isExtendedSidebarOpened, toggleExtendedSidebar } = useAppTheme();
  const isPhone = useIsPhone();
  // Wider screens open a second panel for what is not pinned; a phone's menu unfolds it in place.
  const [isUnfolded, setIsUnfolded] = useState(false);
  const isMoreOpen = isPhone ? isUnfolded : isExtendedSidebarOpened;
  // hooks
  const { preferences: personalPreferences } = usePersonalNavigationPreferences();
  const { preferences: workspacePreferences, isWorkspaceItemPinned } = useWorkspaceNavigationPreferences();
  const navigationItems = useWorkspaceNavigationItems();
  // translation
  const { t } = useTranslation();

  // Filter static navigation items based on personal preferences
  const filteredStaticNavigationItems = useMemo(() => {
    // Home sits with Inbox, Docs and Workbench at the top of the sidebar (sidebar-top.tsx).
    const items = WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS_LINKS.filter((item) => item.key !== "home");
    const personalItems: Array<(typeof items)[0] & { sort_order: number }> = [];

    // Add personal items based on preferences with their sort_order
    // Stickies and Drafts are hidden; their pages still open by address.
    if (personalPreferences.items.your_work?.enabled && WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS["your-work"]) {
      personalItems.push({
        ...WORKSPACE_SIDEBAR_STATIC_NAVIGATION_ITEMS["your-work"],
        sort_order: personalPreferences.items.your_work.sort_order,
      });
    }

    // Sort personal items by sort_order
    personalItems.sort((a, b) => a.sort_order - b.sort_order);

    // Merge static items with sorted personal items
    return [...items, ...personalItems];
  }, [personalPreferences]);

  const sortedNavigationItems = useMemo(
    () =>
      sortBy(
        // oxlint-disable-next-line oxc/no-map-spread
        navigationItems.map((item) => {
          const preference = workspacePreferences.items[item.key];
          return {
            ...item,
            // Views shares its page with All work (Projects section), which owns its highlight.
            highlight: item.key === "views" ? isViewsActive : item.highlight,
            sort_order: preference ? preference.sort_order : 0,
          };
        }),
        "sort_order"
      ),
    [navigationItems, workspacePreferences]
  );

  const hasMore = sortedNavigationItems.some((item) => !isWorkspaceItemPinned(item.key));

  // Main: Home, Your work, then the workspace links in their saved order, then Customize.
  return (
    <div data-tour="sidebar-nav" className="flex flex-col gap-0.5 max-md:grid max-md:grid-cols-2">
      {filteredStaticNavigationItems.map((item) => (
        <SidebarItemBase key={item.key} item={item} />
      ))}
      {sortedNavigationItems.map((item) => (
        <SidebarItemBase
          key={item.key}
          item={item}
          additionalStaticItems={isPhone && isUnfolded ? [item.key] : undefined}
        />
      ))}
      {/* More holds what is unpinned. With everything pinned it is still the way to unpin
          and reorder, so it stays, named for that. A phone's menu has that at its top. */}
      <SidebarNavItem className={cn(!hasMore && "max-md:hidden")}>
        <button
          type="button"
          onClick={() => (isPhone ? setIsUnfolded(!isUnfolded) : toggleExtendedSidebar())}
          className="flex flex-grow items-center gap-1.5 text-13 font-medium text-tertiary"
          id="extended-sidebar-toggle"
          aria-label={t(isMoreOpen ? "Hide more items" : "Show more items")}
        >
          <Ellipsis className="size-4 flex-shrink-0" />
          <span>{t(isMoreOpen ? "Hide" : hasMore ? "More" : "Customize")}</span>
        </button>
      </SidebarNavItem>
    </div>
  );
});
