/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
// components
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { DeleteWorkspaceSection } from "@/components/workspace/delete-workspace-section";
import { WorkspaceDetails } from "@/components/workspace/settings/workspace-details";
import { WorkspaceOwnershipTransfer } from "@/components/workspace/settings/ownership-transfer";
import { WorkspaceModePicker } from "@/components/workspace/settings/workspace-mode";
import { isEdgeBackend } from "@/edge/config";
// hooks
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
// local imports
import { GeneralWorkspaceSettingsHeader } from "./header";

function GeneralWorkspaceSettingsPage() {
  // store hooks
  const { currentWorkspace } = useWorkspace();
  const { t } = useTranslation();
  const { allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  // derived values
  const pageTitle = currentWorkspace?.name
    ? t("workspace_settings.page_label", { workspace: currentWorkspace.name })
    : undefined;

  return (
    <SettingsContentWrapper header={<GeneralWorkspaceSettingsHeader />}>
      <PageHead title={pageTitle} />
      <WorkspaceDetails />
      {isEdgeBackend && <WorkspaceModePicker />}
      {isEdgeBackend && <WorkspaceOwnershipTransfer />}
      {/* The danger zone comes last. */}
      {isAdmin && currentWorkspace && (
        <div className="mt-10">
          <DeleteWorkspaceSection workspace={currentWorkspace} />
        </div>
      )}
    </SettingsContentWrapper>
  );
}

export default observer(GeneralWorkspaceSettingsPage);
