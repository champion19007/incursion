/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Bot, FileText, Home, Inbox, Search } from "lucide-react";
import type { AppSidebarItemData } from "@/components/sidebar/sidebar-item";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useWorkspacePaths } from "@/hooks/use-workspace-paths";

type TDockItem = AppSidebarItemData & { shouldRender: boolean; variant?: "link" | "button" };

type WithDockItemsProps = {
  dockItems: TDockItem[];
};

export function withDockItems<P extends WithDockItemsProps>(WrappedComponent: React.ComponentType<P>) {
  const ComponentWithDockItems = observer(function ComponentWithDockItems(props: Omit<P, keyof WithDockItemsProps>) {
    const { workspaceSlug } = useParams();
    const { isProjectsPath, isDocsPath, isAgentPath, isNotificationsPath } = useWorkspacePaths();
    const { topNavInputRef } = usePowerK();

    // Linear-style rail: each item swaps the panel beside it. Search opens the top bar's search.
    const dockItems: TDockItem[] = [
      {
        label: "Home",
        icon: <Home className="size-5" />,
        href: `/${workspaceSlug}/`,
        isActive: isProjectsPath,
        shouldRender: true,
      },
      {
        label: "Docs",
        icon: <FileText className="size-5" />,
        href: `/${workspaceSlug}/docs/`,
        isActive: isDocsPath,
        shouldRender: true,
      },
      {
        label: "Inbox",
        icon: <Inbox className="size-5" />,
        href: `/${workspaceSlug}/notifications/`,
        isActive: isNotificationsPath,
        shouldRender: true,
      },
      {
        label: "AI agent",
        icon: <Bot className="size-5" />,
        href: `/${workspaceSlug}/agent/`,
        isActive: isAgentPath,
        shouldRender: true,
      },
      {
        label: "Search",
        icon: <Search className="size-5" />,
        variant: "button" as const,
        onClick: () => topNavInputRef?.current?.focus(),
        shouldRender: true,
      },
    ];

    return <WrappedComponent {...(props as P)} dockItems={dockItems} />;
  });

  return ComponentWithDockItems;
}
