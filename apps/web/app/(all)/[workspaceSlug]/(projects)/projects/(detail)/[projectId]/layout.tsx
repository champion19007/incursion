/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { Link, Outlet, useLocation } from "react-router";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Header, Row } from "@incursion/ui";
import { cn } from "@incursion/utils";
// components
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { TabNavigationRoot } from "@/components/navigation/tab-navigation-root";
// hooks
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { useProjectNavigationPreferences } from "@/hooks/use-navigation-preferences";
// layouts
import { ProjectAuthWrapper } from "@/layouts/auth-layout/project-wrapper";
// local imports
import type { Route } from "./+types/layout";

/** Pages that get their title bar here, and who may open them. */
const FEATURE_PAGES: Record<string, { title: string; access: EUserPermissions[] }> = {
  planning: { title: "Goals & ideas", access: [EUserPermissions.ADMIN, EUserPermissions.MEMBER] },
  agile: { title: "Agile planning", access: [EUserPermissions.ADMIN, EUserPermissions.MEMBER] },
  costs: { title: "Budget & costs", access: [EUserPermissions.ADMIN] },
};

function ProjectLayout({ params }: Route.ComponentProps) {
  // router
  const { workspaceSlug, projectId } = params;
  const { pathname } = useLocation();
  const { getPartialProjectById } = useProject();
  const project = getPartialProjectById(projectId);
  const feature = FEATURE_PAGES[pathname.split(`/projects/${projectId}/`)[1]?.split("/")[0] ?? ""];
  // store hooks
  const { sidebarCollapsed } = useAppTheme();
  const { allowPermissions } = useUserPermissions();
  // preferences
  const { preferences: projectPreferences } = useProjectNavigationPreferences();

  return (
    <>
      {projectPreferences.navigationMode === "TABBED" && (
        // Phones have their own tabs, under the title (components/core/app-header.tsx).
        <div className="z-20 hidden md:block">
          <Row className="flex h-header w-full items-center gap-2 border-b border-subtle bg-surface-1">
            <div className="flex h-full w-full items-center gap-2 divide-x divide-subtle">
              <div className="flex size-full flex-1 items-center gap-2">
                <Header className={cn("h-full", { "pl-1.5": !sidebarCollapsed })}>
                  <Header.LeftItem className="flex h-full max-w-full items-center gap-2">
                    <TabNavigationRoot workspaceSlug={workspaceSlug} projectId={projectId} />
                  </Header.LeftItem>
                </Header>
              </div>
            </div>
          </Row>
        </div>
      )}
      <ProjectAuthWrapper workspaceSlug={workspaceSlug} projectId={projectId}>
        {feature ? (
          <div className="flex size-full min-h-0 min-w-0 flex-col">
            {projectPreferences.navigationMode !== "TABBED" && (
              // Phones get the page's own title bar.
              <header className="hidden h-header shrink-0 items-center gap-3 border-b border-subtle bg-surface-1 px-4 md:flex">
                <nav aria-label="Project breadcrumb" className="flex min-w-0 items-center gap-2 text-13">
                  <Link
                    to={`/${workspaceSlug}/projects/${projectId}/issues/`}
                    className="truncate text-secondary hover:text-primary"
                  >
                    {project?.name ?? "Project"}
                  </Link>
                  <span aria-hidden="true" className="text-tertiary">
                    /
                  </span>
                  <span className="truncate font-medium text-primary">{feature.title}</span>
                </nav>
              </header>
            )}
            <div className="min-h-0 min-w-0 flex-1">
              {allowPermissions(feature.access, EUserPermissionsLevel.PROJECT, workspaceSlug, projectId) ? (
                <Outlet />
              ) : (
                <NotAuthorizedView />
              )}
            </div>
          </div>
        ) : (
          <Outlet />
        )}
      </ProjectAuthWrapper>
    </>
  );
}

export default observer(ProjectLayout);
