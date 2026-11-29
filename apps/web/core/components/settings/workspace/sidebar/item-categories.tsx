/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { usePathname } from "next/navigation";
import { useParams } from "react-router";
// plane imports
import { EUserPermissionsLevel } from "@plane/constants";
// components
import { ProjectDropdown } from "@/components/dropdowns/project/dropdown";
import { SettingsSidebarItem } from "@/components/settings/sidebar/item";
// hooks
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
// local imports
import { getSettingsNavHref, SETTINGS_NAV_GROUPS } from "./nav-groups";

export const WorkspaceSettingsSidebarItemCategories = observer(function WorkspaceSettingsSidebarItemCategories() {
  // params
  const { workspaceSlug = "" } = useParams();
  const pathname = usePathname();
  // store hooks
  const { allowPermissions } = useUserPermissions();
  const { joinedProjectIds } = useProject();
  // project-level items open the chosen project's settings (first joined project by default)
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null);
  const projectId = pickedProjectId ?? joinedProjectIds[0];

  return (
    <nav aria-label="Settings" className="mt-3 flex flex-col divide-y divide-subtle px-3 pb-3">
      {SETTINGS_NAV_GROUPS.map((group) => {
        const items = group.items.filter((item) => {
          if (item.scope === "account") return true;
          if (item.scope === "workspace")
            return allowPermissions(item.access, EUserPermissionsLevel.WORKSPACE, workspaceSlug);
          // without a project there is nothing to configure, and no role to check
          return !!projectId && allowPermissions(item.access, EUserPermissionsLevel.PROJECT, workspaceSlug, projectId);
        });
        if (items.length === 0) return null;
        const hasProjectItems = items.some((item) => item.scope === "project");

        return (
          <div key={group.key} className="shrink-0 py-3 first:pt-0 last:pb-0">
            <div className="px-1 pb-1.5 text-12 font-semibold text-tertiary">{group.label}</div>
            {hasProjectItems && joinedProjectIds.length > 1 && (
              <div className="px-2 pb-2">
                <ProjectDropdown
                  value={projectId ?? null}
                  onChange={setPickedProjectId}
                  multiple={false}
                  buttonVariant="border-with-text"
                  buttonContainerClassName="w-full text-left"
                  buttonClassName="w-full"
                />
              </div>
            )}
            <div className="flex flex-col">
              {items.map((item) => {
                const href = getSettingsNavHref(item, workspaceSlug, projectId);
                // general is the settings root, so it must match exactly
                const isActive = item.key === "workspace-general" ? pathname === href : pathname.startsWith(href);

                return (
                  <SettingsSidebarItem key={item.key} as="link" href={href} isActive={isActive} label={item.label} />
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
});
