// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useRef } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ChevronsUpDown } from "lucide-react";
import { cn } from "@incursion/utils";
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { useUser } from "@/hooks/store/user";
import { useIsPhone } from "@/hooks/use-is-phone";
import { phoneTabs } from "./phone-tabs";
import { TopNavCreateButton } from "./top-nav-create-button";
import { UnreadBadge } from "./unread-badge";

const SLOT = "relative grid min-w-0 flex-1 place-items-center rounded-full transition-colors duration-200";

/**
 * Phones: a floating bar with the three main places, the menu, and the round create button beside it.
 * The menu grows out of the bar and holds everything else; the create button keeps its place in its corner.
 */
export const PhoneTabBar = observer(function PhoneTabBar() {
  const { workspaceSlug } = useParams();
  const pathname = usePathname() ?? "";
  const isPhone = useIsPhone();
  const { data: user } = useUser();
  const { sidebarCollapsed, toggleSidebar } = useAppTheme();
  const { unreadNotificationsCount } = useWorkspaceNotifications();
  const menu = useRef<HTMLDivElement | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const isOpen = sidebarCollapsed === false;

  // For the keyboard and screen readers: Escape reaches the menu, and Tab goes on from its start.
  useEffect(() => {
    if (isOpen) menu.current?.focus({ preventScroll: true });
  }, [isOpen]);

  if (!workspaceSlug || !isPhone) return null;

  const close = () => toggleSidebar(true);
  const tabs = phoneTabs(workspaceSlug.toString(), user?.id);
  const tab = tabs.findIndex((one) => one.isActive(pathname));
  // Every other page is reached through the menu, so the menu's slot is lit there.
  const lit = tab < 0 ? tabs.length : tab;

  return (
    <>
      <div
        aria-hidden
        onClick={close}
        className={cn(
          "fixed inset-0 z-[27] touch-none bg-backdrop transition-[opacity,visibility] duration-300",
          !isOpen && "invisible opacity-0"
        )}
      />
      <div
        className={cn(
          // Above the phone's home indicator (needs viewport-fit=cover in app/root.tsx).
          "relative shrink-0 px-4 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
          // The page fades out under the bar instead of being cut off.
          isOpen
            ? "z-[28]"
            : // Stays above the page until the menu has closed.
              "z-[1] bg-surface-1 transition-[z-index] duration-300 ease-[step-end] before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-linear-to-t before:from-surface-1 before:to-transparent"
        )}
      >
        <div className="relative flex gap-3 [--create:0rem] has-[[data-tour=create]]:[--create:4.25rem]">
          <nav
            aria-label="Main"
            data-phone-tabs
            // React 18 has no inert prop.
            ref={(element) => {
              if (element) element.inert = isOpen;
            }}
            className={cn(
              "qq-glass flex h-14 min-w-0 flex-1 rounded-full border border-subtle p-1 shadow-raised-200 transition-opacity duration-300",
              // Or its icons show through the menu.
              isOpen && "opacity-0"
            )}
          >
            <div className="relative flex min-w-0 flex-1">
              {/* Glides to the open tab. */}
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 rounded-full bg-layer-transparent-active transition-[translate] duration-300 ease-[var(--ease-emphasized)] motion-reduce:transition-none"
                style={{ width: `${100 / (tabs.length + 1)}%`, translate: `${lit * 100}% 0` }}
              />
              {tabs.map(({ key, label, icon: Icon, href }, index) => (
                <Link
                  key={key}
                  href={href}
                  aria-label={label}
                  aria-current={index === tab ? "page" : undefined}
                  className={cn(SLOT, index === tab ? "text-primary" : "text-tertiary")}
                >
                  <Icon className="size-6" />
                  {key === "inbox" && (
                    <UnreadBadge
                      count={unreadNotificationsCount.new_unread_notifications_count}
                      className="absolute top-1 left-1/2 ml-1"
                    />
                  )}
                </Link>
              ))}
              <button
                ref={menuButton}
                type="button"
                data-tour="phone-menu"
                aria-label="Open menu"
                aria-expanded={isOpen}
                aria-controls="main-sidebar"
                onClick={() => toggleSidebar(false)}
                className={cn(SLOT, tab < 0 ? "text-primary" : "text-tertiary")}
              >
                <ChevronsUpDown className="size-6" />
              </button>
            </div>
          </nav>
          {/* The menu. Closed, it is cut to the bar's own shape, so opening it looks like the bar growing. */}
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- its own links and keys */}
          <div
            ref={(element) => {
              menu.current = element;
              if (element) element.inert = !isOpen;
            }}
            tabIndex={-1}
            id="main-sidebar"
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a closed dialog tag is not drawn, so it could not grow out of the bar
            role="dialog"
            aria-modal
            aria-label="Menu"
            // Dragged down it closes (lib/phone-sheets.ts), by way of Escape.
            data-phone-sheet
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.defaultPrevented) return;
              close();
              requestAnimationFrame(() => menuButton.current?.focus());
            }}
            // Also for a link to the page that is already open.
            onClick={(event) => (event.target as Element).closest("a[href]") && close()}
            className={cn(
              "absolute inset-x-0 bottom-0 h-[min(46rem,calc(100dvh-6rem))] overflow-hidden rounded-[1.75rem] border border-subtle transition-[clip-path,opacity] duration-300 ease-[var(--ease-emphasized)] outline-none before:absolute before:top-2 before:left-1/2 before:h-1 before:w-9 before:-translate-x-1/2 before:rounded-full before:bg-(--border-color-strong-1) motion-reduce:transition-none",
              isOpen
                ? "[clip-path:inset(0_0_0_0_round_1.75rem)]"
                : "opacity-0 [clip-path:inset(calc(100%-3.5rem)_var(--create)_0_0_round_1.75rem)]"
            )}
          >
            <AppSidebar />
          </div>
          <div onClickCapture={close} className="relative empty:hidden">
            <TopNavCreateButton variant="round" />
          </div>
        </div>
      </div>
    </>
  );
});
