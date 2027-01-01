/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import Link from "next/link";
import { LogOut, UserMinus } from "lucide-react";
import { ROLE } from "@incursion/constants";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { IWorkspaceMember } from "@incursion/types";
import { CustomMenu, CustomSelect } from "@incursion/ui";
import { getFileURL } from "@incursion/utils";
import { useUser } from "@/hooks/store/user";

// The cells the workspace's and a project's member tables share.

/** Picture, name and email, leading to the person's profile. */
export function MemberName({ member, workspaceSlug }: { member: IWorkspaceMember; workspaceSlug: string }) {
  const { avatar_url, display_name, email, first_name, id, last_name } = member;
  return (
    <Link href={`/${workspaceSlug}/profile/${id}`} className="flex w-72 items-center gap-3 max-md:w-44">
      {avatar_url?.trim() ? (
        <img src={getFileURL(avatar_url)} className="size-8 shrink-0 rounded-full object-cover" alt="" />
      ) : (
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-layer-3 text-12 text-secondary uppercase">
          {(display_name || email || "?")[0]}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-primary">{`${first_name} ${last_name}`.trim() || display_name}</span>
        <span className="block truncate text-12 text-secondary" title={email}>
          {email}
        </span>
      </span>
    </Link>
  );
}

type RoleProps = {
  role: number;
  /** The roles to choose from; leave out when this person's role cannot be changed here. */
  options?: string[];
  onChange: (role: number) => Promise<unknown>;
};

/** The role, as a list to choose from when it may be changed. */
export function MemberRole({ role, options, onChange }: RoleProps) {
  const name = (key: number | string) => ROLE[Number(key) as keyof typeof ROLE];
  if (!options) return <span>{name(role)}</span>;
  return (
    <CustomSelect
      value={role}
      onChange={(next: string) =>
        onChange(Number(next)).catch((error) =>
          setToast({
            type: TOAST_TYPE.ERROR,
            title: "The role was not changed",
            message: error?.error ?? "Please try again.",
          })
        )
      }
      label={name(role)}
      buttonClassName="border-none !px-0 hover:bg-transparent"
      input
    >
      {options.map((key) => (
        <CustomSelect.Option key={key} value={Number(key)}>
          {name(key)}
        </CustomSelect.Option>
      ))}
    </CustomSelect>
  );
}

type ActionsProps = { member: IWorkspaceMember; canRemove: boolean; onRemove: () => void };

/** The row's menu: leave for yourself, remove for an admin. */
export const MemberActions = observer(function MemberActions({ member, canRemove, onRemove }: ActionsProps) {
  const { data: currentUser } = useUser();
  const isMe = member.id === currentUser?.id;
  if (!isMe && !canRemove) return null;
  const Icon = isMe ? LogOut : UserMinus;
  return (
    <CustomMenu ellipsis ariaLabel={`Actions for ${member.display_name || member.email}`} placement="bottom-end">
      <CustomMenu.MenuItem onClick={onRemove} className="flex items-center gap-2 text-danger-primary">
        <Icon className="size-3.5" />
        {isMe ? "Leave" : "Remove"}
      </CustomMenu.MenuItem>
    </CustomMenu>
  );
});
