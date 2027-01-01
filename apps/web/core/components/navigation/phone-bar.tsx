// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ChevronLeft, Menu } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { cn } from "@incursion/utils";
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import { phoneParent } from "./phone-tabs";
import { useActiveTab } from "./use-active-tab";
import { useNavigationItems } from "./use-navigation-items";

export const BAR_BUTTON = "-ml-3 grid size-11 shrink-0 place-items-center text-secondary md:hidden";

/** The left end of a phone's title bar: the menu on top-level pages, a back arrow on the pages under them. */
export const PhoneBarButton = observer(function PhoneBarButton() {
  const pathname = usePathname() ?? "";
  const router = useAppRouter();
  const { toggleSidebar } = useAppTheme();
  const parent = phoneParent(pathname);

  if (!parent)
    return (
      <button
        type="button"
        data-tour="phone-menu"
        aria-label="Open menu"
        className={BAR_BUTTON}
        onClick={() => toggleSidebar(false)}
      >
        <Menu className="size-5" />
      </button>
    );
  return (
    <Link
      href={parent}
      aria-label="Back"
      className={BAR_BUTTON}
      onClick={(event) => {
        // A work item is reached from many places, so go back to that one unless it was opened directly.
        if (!pathname.includes("/browse/") || !window.history.state?.idx) return;
        event.preventDefault();
        router.back();
      }}
    >
      <ChevronLeft className="size-6" />
    </Link>
  );
});

/** A project's sections as a row of tabs that scrolls sideways; on wider screens the sidebar lists them. */
export const PhoneProjectTabs = observer(function PhoneProjectTabs({ projectId }: { projectId: string }) {
  const { workspaceSlug } = useParams();
  const pathname = usePathname() ?? "";
  const { t } = useTranslation();
  const { getPartialProjectById } = useProject();
  const { allowPermissions } = useUserPermissions();
  const items = useNavigationItems({
    workspaceSlug: workspaceSlug?.toString() ?? "",
    projectId,
    project: getPartialProjectById(projectId),
    allowPermissions,
  });
  const { isActive } = useActiveTab({ navigationItems: items, pathname, projectId });

  return (
    <nav aria-label="Project" className="flex shrink-0 overflow-x-auto border-b border-subtle bg-surface-1 px-2">
      {items
        .filter((item) => item.shouldRender)
        // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((item) => {
          const active = isActive(item);
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={active ? "page" : undefined}
              ref={active ? (element) => element?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined}
              className={cn(
                "flex h-11 shrink-0 items-center border-b-2 px-3 text-13 font-medium whitespace-nowrap",
                active ? "border-accent-strong text-primary" : "border-transparent text-tertiary"
              )}
            >
              {t(item.i18n_key)}
            </Link>
          );
        })}
    </nav>
  );
});
