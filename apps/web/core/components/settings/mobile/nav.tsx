/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { observer } from "mobx-react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { useTranslation } from "@plane/i18n";
import { BAR_BUTTON } from "@/components/navigation/phone-bar";
import { useUserSettings } from "@/hooks/store/user";

type Props = {
  hamburgerContent: React.ComponentType<{ className?: string }>;
  activePath: string;
};

/** The title bar of a settings page on phones. Its menu slides over the page, as the main one does. */
export const SettingsMobileNav = observer(function SettingsMobileNav(props: Props) {
  const { hamburgerContent: HamburgerContent, activePath } = props;
  const pathname = usePathname();
  // store hooks
  const { sidebarCollapsed, toggleSidebar } = useUserSettings();
  const { t } = useTranslation();

  // Following a link in the menu closes it.
  useEffect(() => toggleSidebar(true), [pathname, toggleSidebar]);

  return (
    <div className="flex h-13 shrink-0 items-center gap-1 border-b border-subtle bg-surface-1 px-4 md:hidden">
      <button type="button" aria-label="Open settings menu" className={BAR_BUTTON} onClick={() => toggleSidebar(false)}>
        <Menu className="size-5" />
      </button>
      <h1 className="min-w-0 truncate text-16 font-semibold text-primary">{activePath ? t(activePath) : "Settings"}</h1>
      {!sidebarCollapsed && (
        <div className="fixed inset-0 z-50 flex">
          <HamburgerContent className="w-[300px] max-w-[85vw] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]" />
          <button
            type="button"
            aria-label="Close settings menu"
            className="flex-1 bg-backdrop"
            onClick={() => toggleSidebar(true)}
          />
        </div>
      )}
    </div>
  );
});
