/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { usePathname } from "next/navigation";
import { useNavigate, useParams } from "react-router";
import { Bell, KeyRound, ShieldCheck, SlidersHorizontal, UserRound } from "lucide-react";
import { EUserPermissionsLevel } from "@incursion/constants";
import { AgentIcon, SearchIcon } from "@incursion/propel/icons";
import { ScrollArea } from "@incursion/propel/scrollarea";
import type { TProfileSettingsTabs } from "@incursion/types";
// components
import { PROJECT_SETTINGS_ICONS } from "@/components/settings/project/sidebar/item-icon";
import { SettingsSidebarItem } from "@/components/settings/sidebar/item";
import { SIDEBAR_SECTION_LABEL } from "@/components/sidebar/sidebar-navigation";
// hooks
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
// local imports
import { WORKSPACE_SETTINGS_ICONS } from "./item-icon";
import { getSettingsNavHref, matchesSettingsSearch, SETTINGS_NAV_GROUPS } from "./nav-groups";
import type { TSettingsNavItem } from "./nav-groups";
import { SettingsProjectSwitcher } from "./project-switcher";

const ACCOUNT_SETTINGS_ICONS: Record<TProfileSettingsTabs, React.ComponentType<{ className?: string }>> = {
  general: UserRound,
  preferences: SlidersHorizontal,
  notifications: Bell,
  security: ShieldCheck,
  ai: AgentIcon,
  "api-tokens": KeyRound,
};

const iconOf = (item: TSettingsNavItem) => {
  if (item.scope === "account") return ACCOUNT_SETTINGS_ICONS[item.tab];
  if (item.scope === "workspace") return WORKSPACE_SETTINGS_ICONS[item.tab];
  return PROJECT_SETTINGS_ICONS[item.tab];
};

export const WorkspaceSettingsSidebarItemCategories = observer(function WorkspaceSettingsSidebarItemCategories() {
  // params
  const { workspaceSlug = "", projectId: projectIdInPath } = useParams();
  const pathname = usePathname();
  // An address typed without its last slash is the same page.
  const here = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const navigate = useNavigate();
  // store hooks
  const { allowPermissions } = useUserPermissions();
  const { joinedProjectIds } = useProject();
  const [query, setQuery] = useState("");
  // Project items open the project in the address, else the one picked here, else the first joined one.
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null);
  const projectId = projectIdInPath ?? pickedProjectId ?? joinedProjectIds[0];
  // Switching project on a project page stays on the same page of the other project.
  const pickProject = (id: string) => {
    setPickedProjectId(id);
    if (projectIdInPath) navigate(pathname.replace(`/projects/${projectIdInPath}/`, `/projects/${id}/`));
  };

  const groups = SETTINGS_NAV_GROUPS.flatMap((group) => {
    const items = group.items.filter((item) => {
      if (!matchesSettingsSearch(group, item, query)) return false;
      if (item.scope === "account") return true;
      if (item.scope === "workspace")
        return allowPermissions(item.access, EUserPermissionsLevel.WORKSPACE, workspaceSlug);
      // without a project there is nothing to configure, and no role to check
      return !!projectId && allowPermissions(item.access, EUserPermissionsLevel.PROJECT, workspaceSlug, projectId);
    });
    return items.length > 0 ? [{ key: group.key, label: group.label, items }] : [];
  });

  const openFirst = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || !groups[0]) return;
    navigate(getSettingsNavHref(groups[0].items[0], workspaceSlug, projectId));
    setQuery("");
  };

  return (
    <>
      <search className="px-3 pb-3">
        <form onSubmit={openFirst}>
          <label className="flex h-8 items-center gap-2 rounded-md border border-subtle bg-surface-1 px-2.5 focus-within:border-accent-strong max-md:h-10">
            <SearchIcon className="size-3.5 shrink-0 text-tertiary" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQuery("")}
              placeholder="Search settings"
              aria-label="Search settings"
              className="w-full min-w-0 bg-transparent text-13 text-primary outline-none placeholder:text-placeholder"
            />
          </label>
        </form>
      </search>
      <ScrollArea
        scrollType="hover"
        orientation="vertical"
        size="sm"
        rootClassName="min-h-0 w-full flex-1 overflow-y-scroll"
      >
        <nav aria-label="Settings" className="flex flex-col gap-5 px-3 pb-4">
          {groups.length === 0 && <p className="px-2 text-13 text-tertiary">No setting matches “{query.trim()}”.</p>}
          {groups.map((group) => (
            <div key={group.key} className="shrink-0">
              <div className={`px-2 pb-1.5 ${SIDEBAR_SECTION_LABEL}`}>{group.label}</div>
              {group.key === "project" && <SettingsProjectSwitcher projectId={projectId} onChange={pickProject} />}
              <div className="flex flex-col gap-px">
                {group.items.map((item) => {
                  const href = getSettingsNavHref(item, workspaceSlug, projectId);
                  // A General page is the root of its section, so it must match exactly.
                  const isActive = item.tab === "general" ? here === href : here.startsWith(href);
                  const Icon = iconOf(item);

                  return (
                    <SettingsSidebarItem
                      key={item.key}
                      as="link"
                      href={href}
                      isActive={isActive}
                      label={item.label}
                      iconNode={<Icon className="size-4 shrink-0" />}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </ScrollArea>
    </>
  );
});
