/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
// plane imports
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { ProjectSettingsSectionList } from "@/components/sections";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
// hooks
import { useProject } from "@/hooks/store/use-project";
import { useSection } from "@/hooks/store/use-section";
import { useUserPermissions } from "@/hooks/store/user";
// local imports
import { SectionsProjectSettingsHeader } from "./header";

function SectionsSettingsPage() {
  // router
  const { workspaceSlug, projectId } = useParams();
  // store hooks
  const { currentProjectDetails } = useProject();
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const { fetchProjectSections } = useSection();

  const pageTitle = currentProjectDetails?.name ? `${currentProjectDetails?.name} - Sections` : undefined;

  // derived values
  const canPerformProjectMemberActions = allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.PROJECT
  );

  useSWR(
    workspaceSlug && projectId ? `PROJECT_SECTIONS_${projectId}` : null,
    workspaceSlug && projectId ? () => fetchProjectSections(workspaceSlug.toString(), projectId.toString()) : null
  );

  if (workspaceUserInfo && !canPerformProjectMemberActions) {
    return <NotAuthorizedView section="settings" isProjectView className="h-auto" />;
  }

  return (
    <SettingsContentWrapper header={<SectionsProjectSettingsHeader />}>
      <PageHead title={pageTitle} />
      <div className="size-full">
        <ProjectSettingsSectionList />
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(SectionsSettingsPage);
