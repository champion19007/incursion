// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@plane/utils";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useUser } from "@/hooks/store/user";
import { phoneTabs } from "./phone-tabs";

const TAB = "relative flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-11 font-semibold";

/** Bottom navigation on phones, like a mobile app's tab bar. Hidden from tablet width up. */
export const PhoneTabBar = observer(function PhoneTabBar() {
  const { workspaceSlug } = useParams();
  const pathname = usePathname() ?? "";
  const { data: user } = useUser();
  const { togglePowerKModal } = usePowerK();
  const { unreadNotificationsCount } = useWorkspaceNotifications();
  const unread = unreadNotificationsCount.total_unread_notifications_count;
  if (!workspaceSlug) return null;

  return (
    <nav
      aria-label="Main"
      // Pads itself above the phone's home indicator (needs viewport-fit=cover in app/root.tsx).
      className="flex shrink-0 border-t border-subtle bg-canvas pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {phoneTabs(workspaceSlug.toString(), user?.id).map((tab) => {
        const active = tab.isActive(pathname);
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(TAB, active ? "text-primary" : "text-tertiary")}
          >
            <tab.icon className="size-5" />
            {tab.label}
            {tab.key === "inbox" && unread > 0 && (
              <span className="absolute top-1.5 left-1/2 ml-1 min-w-4 rounded-full bg-accent-primary px-1 text-center text-10 leading-4 text-on-accent">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>
        );
      })}
      <button type="button" onClick={() => togglePowerKModal(true)} className={cn(TAB, "text-tertiary")}>
        <Search className="size-5" />
        Search
      </button>
    </nav>
  );
});
