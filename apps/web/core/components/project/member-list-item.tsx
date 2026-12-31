/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { EUserPermissions, EUserPermissionsLevel, ROLE } from "@incursion/constants";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { IWorkspaceMember } from "@incursion/types";
import { Table } from "@incursion/ui";
import { renderFormattedDate } from "@incursion/utils";
// components
import { MemberActions, MemberName, MemberRole } from "@/components/common/member-cells";
// hooks
import { useMember } from "@/hooks/store/use-member";
import { useUser, useUserPermissions } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import { useIsPhone } from "@/hooks/use-is-phone";
// store
import type { IProjectMemberDetails } from "@/store/member/project/base-project-member.store";
import type { IMemberFilters } from "@/store/member/utils";
// local imports
import { ConfirmProjectMemberRemove } from "./confirm-project-member-remove";
import { MemberHeaderColumn } from "./member-header-column";

type TRow = Omit<IProjectMemberDetails, "member"> & { member: IWorkspaceMember };
type Props = { memberDetails: (IProjectMemberDetails | null)[]; projectId: string; workspaceSlug: string };

/** Everyone in the project. Its admins change roles and remove people; anyone can leave. */
export const ProjectMemberListItem = observer(function ProjectMemberListItem(props: Props) {
  const { memberDetails, projectId, workspaceSlug } = props;
  const router = useAppRouter();
  const isPhone = useIsPhone();
  const [removing, setRemoving] = useState<IWorkspaceMember | null>(null);
  const { data: currentUser } = useUser();
  const { allowPermissions, leaveProject } = useUserPermissions();
  const {
    project: {
      removeMemberFromProject,
      updateMemberRole,
      filters: { getFilters, updateFilters },
    },
    workspace: { getWorkspaceMemberDetails },
  } = useMember();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT, workspaceSlug, projectId);
  const workspaceRole = (userId: string | undefined) =>
    Number(userId && getWorkspaceMemberDetails(userId)?.role) as EUserPermissions;

  /**
   * The roles someone may be given here. Workspace admins change their own; project admins change
   * anyone's but their own and a workspace admin's. A workspace guest stays a guest in its projects.
   */
  const rolesFor = (userId: string) => {
    const isMe = userId === currentUser?.id;
    const isWorkspaceAdmin = workspaceRole(userId) === EUserPermissions.ADMIN;
    if (isMe ? !isWorkspaceAdmin : !isAdmin || isWorkspaceAdmin) return undefined;
    return workspaceRole(userId) === EUserPermissions.GUEST ? [String(EUserPermissions.GUEST)] : Object.keys(ROLE);
  };

  const remove = async (memberId: string) => {
    try {
      if (memberId === currentUser?.id) {
        await leaveProject(workspaceSlug, projectId);
        router.push(`/${workspaceSlug}/projects`);
      } else await removeMemberFromProject(workspaceSlug, projectId, memberId);
    } catch (error: any) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: memberId === currentUser?.id ? "You are still in this project" : "They were not removed",
        message: error?.error ?? "Please try again.",
      });
    }
  };

  const heading = (property: "full_name" | "display_name" | "role" | "joining_date") => () => (
    <MemberHeaderColumn
      property={property}
      displayFilters={getFilters(projectId)}
      handleDisplayFilterUpdate={(changed: Partial<IMemberFilters>) => updateFilters(projectId, changed)}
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
      tdRender: ({ member, original_role }: TRow) => (
        <MemberRole
          role={original_role ?? EUserPermissions.GUEST}
          options={rolesFor(member.id)}
          onChange={(next) => updateMemberRole(workspaceSlug, projectId, member.id, next)}
        />
      ),
    },
    {
      key: "joined",
      content: "",
      thRender: heading("joining_date"),
      tdRender: ({ member }: TRow) => <span>{renderFormattedDate(member.joining_date)}</span>,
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
    <>
      {removing && (
        <ConfirmProjectMemberRemove
          isOpen
          onClose={() => setRemoving(null)}
          data={{ id: removing.id, display_name: removing.display_name || "" }}
          onSubmit={() => remove(removing.id)}
        />
      )}
      <Table<TRow>
        // A phone has room for the name and the role.
        columns={isPhone ? columns.filter(({ key }) => !["display", "joined"].includes(key)) : columns}
        data={memberDetails.filter((row) => row !== null) as unknown as TRow[]}
        keyExtractor={({ member }) => member.id}
        tHeadClassName="border-b border-subtle"
        thClassName="text-left font-medium"
        tHeadTrClassName="divide-x-0"
        tBodyTrClassName="divide-x-0"
      />
    </>
  );
});
