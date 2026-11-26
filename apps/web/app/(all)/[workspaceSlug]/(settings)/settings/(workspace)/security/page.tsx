/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { WorkspaceSettingsTabHeader } from "@/components/settings/workspace/tab-header";
import { ApprovedDomains } from "@/components/workspace/settings/approved-domains";
import { ScimProvisioning, SingleSignOn } from "@/components/workspace/settings/single-sign-on";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";

function SecurityPage() {
  const { workspaceSlug } = useParams();
  const { currentWorkspace } = useWorkspace();
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);

  if (workspaceUserInfo && !isAdmin) return <NotAuthorizedView section="settings" className="h-auto" />;

  return (
    <SettingsContentWrapper header={<WorkspaceSettingsTabHeader tab="security" />} hugging>
      <PageHead title={currentWorkspace?.name ? `${currentWorkspace.name} - Security` : undefined} />
      <div className="flex w-full flex-col gap-y-6">
        <SettingsHeading
          title="Security"
          description="Who can join this workspace, how they sign in, and how your directory manages them."
        />
        <ApprovedDomains workspaceSlug={workspaceSlug?.toString() ?? ""} />
        <SingleSignOn workspaceSlug={workspaceSlug?.toString() ?? ""} />
        <ScimProvisioning workspaceSlug={workspaceSlug?.toString() ?? ""} />
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(SecurityPage);
