/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { EUserPermissions, EUserPermissionsLevel, ROLE } from "@incursion/constants";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { IWorkspaceMember } from "@incursion/types";
import { Table } from "@incursion/ui";
// components
import { MemberActions, MemberName, MemberRole } from "@/components/common/member-cells";
import { MemberHeaderColumn } from "@/components/project/member-header-column";
import { ConfirmWorkspaceMemberRemove } from "@/components/workspace/confirm-workspace-member-remove";
// hooks
import { useMember } from "@/hooks/store/use-member";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUser, useUserPermissions, useUserSettings } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import { useIsPhone } from "@/hooks/use-is-phone";
import type { IMemberFilters } from "@/store/member/utils";

type TRow = { member: IWorkspaceMember; role: EUserPermissions };
type Props = { memberDetails: (IWorkspaceMember | null)[] };

/** Everyone in the workspace. Admins change the role of others and remove them; anyone can leave. */
export const WorkspaceMembersListItem = observer(function WorkspaceMembersListItem({ memberDetails }: Props) {
  const { workspaceSlug } = useParams();
  const router = useAppRouter();
  const isPhone = useIsPhone();
  const [removing, setRemoving] = useState<IWorkspaceMember | null>(null);
  const { data: currentUser } = useUser();
  const {
    workspace: {
      removeMemberFromWorkspace,
      updateMember,
      filtersStore: { filters, updateFilters },
    },
  } = useMember();
  const { allowPermissions, leaveWorkspace } = useUserPermissions();
  const { getWorkspaceRedirectionUrl } = useWorkspace();
  const { fetchCurrentUserSettings } = useUserSettings();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);

  const remove = async (memberId: string) => {
    try {
      if (memberId === currentUser?.id) {
        await leaveWorkspace(workspaceSlug);
        await fetchCurrentUserSettings();
        router.push(getWorkspaceRedirectionUrl());
      } else await removeMemberFromWorkspace(workspaceSlug, memberId);
    } catch (error: any) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: memberId === currentUser?.id ? "You are still in this workspace" : "They were not removed",
        message: error?.error ?? "Please try again.",
      });
    }
  };

  const heading = (property: "full_name" | "display_name" | "role") => () => (
    <MemberHeaderColumn
      property={property}
      displayFilters={filters}
      handleDisplayFilterUpdate={(changed: Partial<IMemberFilters>) => updateFilters(changed)}
    />
  );
  // The table calls these as functions; they are not components.
  /* oxlint-disable react/no-unstable-nested-components */
  const columns = [
    {
      key: "name",
      content: "",
      thRender: heading("full_name"),
      tdRender: ({ member }: TRow) => <MemberName member={member} workspaceSlug={workspaceSlug} />,
    },
    {
      key: "display",
      content: "",
      thRender: heading("display_name"),
      tdRender: ({ member }: TRow) => (
        <span className="block w-32 truncate" title={member.display_name}>
          {member.display_name}
        </span>
      ),
    },
    {
      key: "role",
      content: "",
      thRender: heading("role"),
      tdRender: ({ member, role }: TRow) => (
        <MemberRole
          role={role}
          options={isAdmin && member.id !== currentUser?.id ? Object.keys(ROLE) : undefined}
          onChange={(next) => updateMember(workspaceSlug, member.id, { role: next })}
        />
      ),
    },
    {
      key: "actions",
      content: "",
      thRender: () => <span className="sr-only">Actions</span>,
      tdRender: ({ member }: TRow) => (
        <div className="flex justify-end">
          <MemberActions member={member} canRemove={isAdmin} onRemove={() => setRemoving(member)} />
        </div>
      ),
    },
  ];
  /* oxlint-enable react/no-unstable-nested-components */

  return (
    <div className="grid border-t border-subtle">
      {removing && (
        <ConfirmWorkspaceMemberRemove
          isOpen
          onClose={() => setRemoving(null)}
          userDetails={{ id: removing.id, display_name: removing.display_name || "" }}
          onSubmit={() => remove(removing.id)}
        />
      )}
      <Table<TRow>
        // A phone has room for the name and the role.
        columns={isPhone ? columns.filter(({ key }) => key !== "display") : columns}
        data={memberDetails.filter((row) => row !== null) as unknown as TRow[]}
        keyExtractor={({ member }) => member.id}
        tHeadClassName="border-b border-subtle"
        thClassName="text-left font-medium"
        tHeadTrClassName="divide-x-0"
        tBodyTrClassName="divide-x-0"
      />
    </div>
  );
});
