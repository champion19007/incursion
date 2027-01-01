/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
// types
import { EUserPermissions, EUserPermissionsLevel, ROLE } from "@incursion/constants";
import { download, generateCsv, mkConfig } from "export-to-csv";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { SearchIcon } from "@incursion/propel/icons";
import { cn } from "@incursion/utils";
// components
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { MemberListFiltersDropdown } from "@/components/project/dropdowns/filters/member-list";
import { WorkspaceMembersList } from "@/components/workspace/settings/members-list";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { InvitePeopleModal } from "@/components/workspace/invite/invite-people";
// hooks
import { useMember } from "@/hooks/store/use-member";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import { useIsPhone } from "@/hooks/use-is-phone";
// local imports
import type { Route } from "./+types/page";

const WorkspaceMembersSettingsPage = observer(function WorkspaceMembersSettingsPage({ params }: Route.ComponentProps) {
  // states
  const [inviteModal, setInviteModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  // router
  const { workspaceSlug } = params;
  // store hooks
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const {
    workspace: { workspaceMemberIds, filtersStore, getFilteredWorkspaceMemberIds, getWorkspaceMemberDetails },
  } = useMember();
  const { currentWorkspace } = useWorkspace();
  const { t } = useTranslation();
  const isPhone = useIsPhone();

  // derived values
  const canPerformWorkspaceAdminActions = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  const canPerformWorkspaceMemberActions = allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.WORKSPACE
  );

  /** The members shown (role filter applied) as a spreadsheet, for admins: emails stay with admins. */
  const exportMembers = () => {
    const rows = getFilteredWorkspaceMemberIds(workspaceSlug).flatMap((id) => {
      const details = getWorkspaceMemberDetails(id);
      if (!details) return [];
      const { member } = details;
      return [
        {
          Name: `${member.first_name ?? ""} ${member.last_name ?? ""}`.trim(),
          "Display name": member.display_name ?? "",
          Email: member.email ?? details.email ?? "",
          Role: ROLE[details.role as keyof typeof ROLE] ?? "",
        },
      ];
    });
    if (rows.length === 0) return;
    const config = mkConfig({ filename: `${workspaceSlug}-members`, useKeysAsHeaders: true });
    download(config)(generateCsv(config)(rows));
  };

  // Handler for role filter updates
  const handleRoleFilterUpdate = (role: string) => {
    const currentFilters = filtersStore.filters;
    const currentRoles = currentFilters?.roles || [];
    const updatedRoles = currentRoles.includes(role) ? currentRoles.filter((r) => r !== role) : [...currentRoles, role];

    filtersStore.updateFilters({
      roles: updatedRoles.length > 0 ? updatedRoles : undefined,
    });
  };

  // derived values
  const pageTitle = currentWorkspace?.name ? `${currentWorkspace.name} - Members` : undefined;
  const appliedRoleFilters = filtersStore.filters?.roles || [];

  // if user is not authorized to view this page
  if (workspaceUserInfo && !canPerformWorkspaceMemberActions) {
    return <NotAuthorizedView />;
  }

  return (
    <SettingsContentWrapper>
      <PageHead title={pageTitle} />
      <InvitePeopleModal isOpen={inviteModal} onClose={() => setInviteModal(false)} />
      <section
        className={cn("size-full", {
          "opacity-60": !canPerformWorkspaceMemberActions,
        })}
      >
        <div className="flex flex-col gap-4 pb-3.5">
          <SettingsHeading
            title={t("workspace_settings.settings.members.title")}
            description={`Everyone who can open this workspace, and what each of them can do.${workspaceMemberIds?.length ? ` ${workspaceMemberIds.length} in all.` : ""}`}
          />
          <div className="flex items-center gap-2 max-md:flex-wrap">
            <div className="flex h-[30px] items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 max-md:h-9 max-md:w-full md:mr-auto md:w-64">
              <SearchIcon className="h-3.5 w-3.5 text-placeholder" />
              <input
                data-inline-input
                className="w-full border-none bg-transparent text-13 outline-none placeholder:text-placeholder"
                placeholder="Search members"
                aria-label="Search members"
                value={searchQuery}
                // On phones this would open the keyboard over the list.
                // eslint-disable-next-line jsx-a11y/no-autofocus
                autoFocus={!isPhone}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <MemberListFiltersDropdown
              appliedFilters={appliedRoleFilters}
              handleUpdate={handleRoleFilterUpdate}
              memberType="workspace"
            />
            {canPerformWorkspaceAdminActions && (
              <Button variant="secondary" size="lg" onClick={exportMembers}>
                {t("Export CSV")}
              </Button>
            )}
            {canPerformWorkspaceAdminActions && (
              <Button variant="primary" size="lg" onClick={() => setInviteModal(true)}>
                {t("workspace_settings.settings.members.add_member")}
              </Button>
            )}
          </div>
        </div>
        <WorkspaceMembersList searchQuery={searchQuery} isAdmin={canPerformWorkspaceAdminActions} />
      </section>
    </SettingsContentWrapper>
  );
});

export default WorkspaceMembersSettingsPage;
