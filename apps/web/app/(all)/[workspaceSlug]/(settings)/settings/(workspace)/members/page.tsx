/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
// types
import { EUserPermissions, EUserPermissionsLevel, ROLE } from "@plane/constants";
import { download, generateCsv, mkConfig } from "export-to-csv";
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import { SearchIcon } from "@plane/propel/icons";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { IWorkspaceBulkInviteFormData } from "@plane/types";
import { cn } from "@plane/utils";
// components
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { CountChip } from "@/components/common/count-chip";
import { PageHead } from "@/components/core/page-title";
import { MemberListFiltersDropdown } from "@/components/project/dropdowns/filters/member-list";
import { WorkspaceMembersList } from "@/components/workspace/settings/members-list";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SendWorkspaceInvitationModal } from "@/components/workspace/members";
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
    workspace: {
      workspaceMemberIds,
      inviteMembersToWorkspace,
      filtersStore,
      getFilteredWorkspaceMemberIds,
      getWorkspaceMemberDetails,
    },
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

  const handleWorkspaceInvite = async (data: IWorkspaceBulkInviteFormData) => {
    try {
      const response = (await inviteMembersToWorkspace(workspaceSlug, data)) as unknown as
        | { message?: string; email_not_sent?: boolean }
        | undefined;

      setInviteModal(false);

      // On edge an invitation stands even when its email could not go out; say so, with the link to share.
      setToast({
        type: response?.email_not_sent ? TOAST_TYPE.WARNING : TOAST_TYPE.SUCCESS,
        title: response?.email_not_sent ? "Invited, but not emailed" : "Success!",
        message: response?.email_not_sent
          ? (response.message ?? "")
          : t("workspace_settings.settings.members.invitations_sent_successfully"),
      });
    } catch (error: unknown) {
      let message = undefined;
      if (error instanceof Error) {
        const err = error as Error & { error?: string };
        message = err.error;
      }
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error!",
        message: `${message ?? t("something_went_wrong_please_try_again")}`,
      });

      throw error;
    }
  };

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
    return <NotAuthorizedView section="settings" className="h-auto" />;
  }

  return (
    <SettingsContentWrapper hugging>
      <PageHead title={pageTitle} />
      <SendWorkspaceInvitationModal
        isOpen={inviteModal}
        onClose={() => setInviteModal(false)}
        onSubmit={handleWorkspaceInvite}
      />
      <section
        className={cn("size-full", {
          "opacity-60": !canPerformWorkspaceMemberActions,
        })}
      >
        <div className="flex items-center justify-between gap-4 pb-3.5 max-md:flex-col max-md:items-stretch max-md:gap-3">
          <h1 className="flex items-center gap-2.5 text-24 font-semibold max-md:hidden">
            {t("workspace_settings.settings.members.title")}
            {workspaceMemberIds && workspaceMemberIds.length > 0 && (
              <CountChip count={workspaceMemberIds.length} className="m-auto h-5" />
            )}
          </h1>
          <div className="flex items-center gap-2 max-md:flex-wrap">
            <div className="flex items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 py-1.5 max-md:w-full">
              <SearchIcon className="h-3.5 w-3.5 text-placeholder" />
              <input
                data-inline-input
                className="w-full max-w-[234px] border-none bg-transparent text-body-xs-regular outline-none placeholder:text-placeholder"
                placeholder={`${t("search")}...`}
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
