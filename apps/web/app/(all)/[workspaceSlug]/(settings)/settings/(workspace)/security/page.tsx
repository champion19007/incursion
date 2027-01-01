/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { AccessRules, DomainProofs } from "@/components/pro/access-rules";
import { usePlan } from "@/components/pro/plan";
import { ProOnly } from "@/components/pro/pro-only";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { ApprovedDomains } from "@/components/workspace/settings/approved-domains";
import { ScimProvisioning, SingleSignOn } from "@/components/workspace/settings/single-sign-on";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";

function SecurityPage() {
  const slug = useParams().workspaceSlug?.toString() ?? "";
  const { plan, error, reload, has } = usePlan(slug);
  const { currentWorkspace } = useWorkspace();
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);

  if (workspaceUserInfo && !isAdmin) return <NotAuthorizedView />;

  return (
    <SettingsContentWrapper>
      <PageHead title={currentWorkspace?.name ? `${currentWorkspace.name} - Security` : undefined} />
      <div className="flex w-full flex-col">
        <SettingsHeading
          title="Security"
          description="Who can join this workspace, how they sign in, and how your directory manages them."
        />
        <ApprovedDomains workspaceSlug={slug} />
        {(has("sso") || has("scim")) && <DomainProofs workspaceSlug={slug} />}
        {plan ? (
          <>
            <ProOnly workspaceSlug={slug} feature="sso">
              <SingleSignOn workspaceSlug={slug} />
            </ProOnly>
            <ProOnly workspaceSlug={slug} feature="scim">
              <ScimProvisioning workspaceSlug={slug} />
            </ProOnly>
            <ProOnly workspaceSlug={slug} feature={has("required_two_factor") ? "required_two_factor" : "ip_limits"}>
              <AccessRules workspaceSlug={slug} />
            </ProOnly>
          </>
        ) : (
          <SettingsLoading className="mt-10" error={error} onRetry={reload} />
        )}
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(SecurityPage);
