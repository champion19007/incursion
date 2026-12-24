/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
// components
import { PageHead } from "@/components/core/page-title";
import { ProjectDetailsForm } from "@/components/project/form";
import { ProjectDetailsFormLoader } from "@/components/project/form-loader";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsSection } from "@/components/settings/section";
// hooks
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
// local imports
import type { Route } from "./+types/page";
import { GeneralProjectSettingsControlSection } from "@/components/project/settings/control-section";
import { DueSoonSetting } from "@/components/project/settings/due-soon-setting";
import { ProjectExportEmail } from "@/components/project/settings/export-email";
import { ProjectInboundWebhook } from "@/components/project/settings/inbound-webhook";
import { ProjectWatchSetting } from "@/components/project/settings/watch-setting";
import { isEdgeBackend } from "@/edge/config";

function ProjectSettingsPage({ params }: Route.ComponentProps) {
  // router
  const { workspaceSlug, projectId } = params;
  // store hooks
  const { currentProjectDetails } = useProject();
  const { allowPermissions } = useUserPermissions();
  // derived values
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT, workspaceSlug, projectId);

  const pageTitle = currentProjectDetails?.name ? `${currentProjectDetails?.name} - General Settings` : undefined;

  return (
    <SettingsContentWrapper>
      <PageHead title={pageTitle} />
      <div className={`w-full ${isAdmin ? "" : "opacity-60"}`}>
        <SettingsHeading title="General" description="This project's name, look and defaults." className="mb-6" />
        {currentProjectDetails ? (
          <ProjectDetailsForm
            project={currentProjectDetails}
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            isAdmin={isAdmin}
          />
        ) : (
          <ProjectDetailsFormLoader />
        )}
      </div>
      {/* The first row is each member's own choice, so it is never dimmed for non-admins. */}
      {isEdgeBackend && currentProjectDetails && (
        <SettingsSection title="Notifications and due dates">
          <ProjectWatchSetting workspaceSlug={workspaceSlug} projectId={projectId} />
          <DueSoonSetting workspaceSlug={workspaceSlug} projectId={projectId} disabled={!isAdmin} />
        </SettingsSection>
      )}
      {isEdgeBackend && isAdmin && (
        <SettingsSection title="Data">
          <ProjectInboundWebhook workspaceSlug={workspaceSlug} projectId={projectId} />
          <ProjectExportEmail workspaceSlug={workspaceSlug} projectId={projectId} />
        </SettingsSection>
      )}
      {isAdmin && <GeneralProjectSettingsControlSection projectId={projectId} />}
    </SettingsContentWrapper>
  );
}

export default observer(ProjectSettingsPage);
