// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { useParams, usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
// plane imports
import { ScrollArea } from "@plane/propel/scrollarea";
import { cn } from "@plane/utils";
// local imports
import { getSettingsNavLabel } from "./workspace/sidebar/nav-groups";

/** "Settings › Page" over a full-width rule, as in Shortcut. The page name comes from the settings menu. */
export const SettingsTitle = observer(function SettingsTitle() {
  const { workspaceSlug = "", projectId } = useParams();
  const pathname = usePathname();
  const label = getSettingsNavLabel(pathname, workspaceSlug.toString(), projectId?.toString());

  return (
    // Phones name the page in SettingsMobileNav.
    <div className="hidden h-11 shrink-0 items-center border-b border-subtle px-page-x md:flex lg:px-8">
      <h1 className="flex items-center gap-1.5 text-14 font-semibold">
        <span className="text-tertiary">Settings</span>
        {label && (
          <>
            <ChevronRight className="size-3.5 text-placeholder" aria-hidden />
            <span className="text-primary">{label}</span>
          </>
        )}
      </h1>
    </div>
  );
});

type Props = {
  children: React.ReactNode;
  hugging?: boolean;
};

export function SettingsContentWrapper(props: Props) {
  const { children, hugging = false } = props;

  return (
    <div className="@container flex size-full grow flex-col overflow-hidden">
      <SettingsTitle />
      <ScrollArea scrollType="hover" orientation="vertical" size="sm" className="size-full grow overflow-y-scroll">
        <div
          className={cn("qq-settings py-6", {
            "w-full px-page-x lg:px-12": hugging,
            // Left-aligned next to the settings nav, as in Shortcut, not centred in the panel.
            "w-full max-w-225 px-page-x lg:px-8": !hugging,
          })}
        >
          {children}
        </div>
      </ScrollArea>
    </div>
  );
}
