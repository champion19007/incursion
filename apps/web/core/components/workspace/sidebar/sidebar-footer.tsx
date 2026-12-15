// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The account menu: the one way into settings, as in Shortcut. A chip at the foot of the sidebar,
// and an avatar in the top bar on phones, where the sidebar is hidden.

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Blocks, ChevronsUpDown, Keyboard, LogOut, Settings, ToggleRight, UserPlus } from "lucide-react";
// plane imports
import { EUserPermissions, EUserPermissionsLevel, WORKSPACE_SETTINGS } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { IWorkspaceBulkInviteFormData } from "@plane/types";
import { Avatar, CustomMenu } from "@plane/ui";
import { cn, getFileURL, joinUrlPath } from "@plane/utils";
// components
import { SendWorkspaceInvitationModal } from "@/components/workspace/members";
// hooks
import { useMember } from "@/hooks/store/use-member";
import { useProject } from "@/hooks/store/use-project";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useUser, useUserPermissions, useUserProfile } from "@/hooks/store/user";

const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

const ITEM = "flex items-center gap-2";

export const AccountMenu = observer(function AccountMenu({ variant }: { variant: "chip" | "avatar" }) {
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const { t } = useTranslation();
  const router = useRouter();
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  // store hooks
  const { data: currentUser, signOut } = useUser();
  const { data: userProfile, updateUserTheme } = useUserProfile();
  const { allowPermissions } = useUserPermissions();
  const { joinedProjectIds } = useProject();
  const { toggleShortcutsListModal } = usePowerK();
  const {
    workspace: { inviteMembersToWorkspace },
  } = useMember();
  const { theme, setTheme } = useTheme();
  // derived values
  const canSee = (access: Parameters<typeof allowPermissions>[0]) =>
    allowPermissions(access, EUserPermissionsLevel.WORKSPACE, slug);
  const canInvite = canSee([EUserPermissions.ADMIN]);
  // Features are per project: open the first project this person administers.
  const featuresProjectId = joinedProjectIds.find((id) =>
    allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT, slug, id)
  );
  const currentTheme = userProfile?.theme?.theme ?? theme;

  const changeTheme = (value: string) => {
    setTheme(value);
    updateUserTheme({ theme: value }).catch(() =>
      setToast({ type: TOAST_TYPE.ERROR, title: "Theme not saved", message: "Please try again." })
    );
  };

  // Same outcome as Settings > Members: an invitation stands even when its email could not go out.
  const invite = async (data: IWorkspaceBulkInviteFormData) => {
    try {
      const response = (await inviteMembersToWorkspace(slug, data)) as unknown as
        | { message?: string; email_not_sent?: boolean }
        | undefined;
      setIsInviteOpen(false);
      setToast({
        type: response?.email_not_sent ? TOAST_TYPE.WARNING : TOAST_TYPE.SUCCESS,
        title: response?.email_not_sent ? "Invited, but not emailed" : "Success!",
        message: response?.email_not_sent
          ? (response.message ?? "")
          : t("workspace_settings.settings.members.invitations_sent_successfully"),
      });
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error!",
        message: (error as { error?: string })?.error ?? t("something_went_wrong_please_try_again"),
      });
      throw error;
    }
  };

  const handleSignOut = () =>
    signOut().catch(() =>
      setToast({
        type: TOAST_TYPE.ERROR,
        title: t("auth.sign_out.toast.error.title"),
        message: t("auth.sign_out.toast.error.message"),
      })
    );

  const avatar = (size: number) => (
    <Avatar
      name={currentUser?.display_name}
      src={getFileURL(currentUser?.avatar_url ?? "")}
      size={size}
      shape="circle"
    />
  );

  return (
    <>
      {canInvite && (
        <SendWorkspaceInvitationModal isOpen={isInviteOpen} onClose={() => setIsInviteOpen(false)} onSubmit={invite} />
      )}
      <CustomMenu
        className={cn({ "w-full": variant === "chip" })}
        customButtonClassName={cn({ "w-full": variant === "chip" })}
        customButton={
          variant === "chip" ? (
            <span className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-ink-hover">
              {avatar(24)}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-13 font-medium text-ink-text">{currentUser?.display_name}</span>
                <span className="block truncate text-11 text-ink-text-muted">{currentUser?.email}</span>
              </span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-ink-text-muted" />
            </span>
          ) : (
            <span className="flex size-8 items-center justify-center rounded-md hover:bg-layer-1-hover">
              {avatar(20)}
            </span>
          )
        }
        ariaLabel="Account menu"
        placement={variant === "chip" ? "top-start" : "bottom-end"}
        maxHeight="2xl"
        optionsClassName="w-64 p-1.5"
        closeOnSelect
      >
        <div className="flex items-center gap-2 border-b border-subtle px-2 pt-1 pb-2.5">
          {avatar(28)}
          <div className="min-w-0">
            <p className="truncate text-13 font-medium text-primary">{currentUser?.display_name}</p>
            <p className="truncate text-11 text-tertiary">{currentUser?.email}</p>
          </div>
        </div>
        <div className="border-b border-subtle py-1">
          <CustomMenu.MenuItem className={ITEM} onClick={() => router.push(`/${slug}/settings/`)}>
            <Settings className="size-3.5 shrink-0" />
            Settings
          </CustomMenu.MenuItem>
          {featuresProjectId && (
            <CustomMenu.MenuItem
              className={ITEM}
              onClick={() => router.push(`/${slug}/settings/projects/${featuresProjectId}/features/`)}
            >
              <ToggleRight className="size-3.5 shrink-0" />
              Features
            </CustomMenu.MenuItem>
          )}
          {canSee(WORKSPACE_SETTINGS.integrations.access) && (
            <CustomMenu.MenuItem
              className={ITEM}
              onClick={() => router.push(`/${joinUrlPath(slug, WORKSPACE_SETTINGS.integrations.href)}/`)}
            >
              <Blocks className="size-3.5 shrink-0" />
              Integrations
            </CustomMenu.MenuItem>
          )}
          {canInvite && (
            <CustomMenu.MenuItem className={ITEM} onClick={() => setIsInviteOpen(true)}>
              <UserPlus className="size-3.5 shrink-0" />
              Invite members
            </CustomMenu.MenuItem>
          )}
        </div>
        <div className="border-b border-subtle py-1">
          <CustomMenu.MenuItem className={ITEM} onClick={() => toggleShortcutsListModal(true)}>
            <Keyboard className="size-3.5 shrink-0" />
            Keyboard shortcuts
          </CustomMenu.MenuItem>
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-13 text-secondary">
            <span>Theme</span>
            <div role="radiogroup" aria-label="Theme" className="flex rounded-md bg-layer-1 p-0.5">
              {THEMES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={currentTheme === option.value}
                  onClick={() => changeTheme(option.value)}
                  className={cn("rounded px-1.5 py-0.5 text-11 font-medium text-tertiary hover:text-primary", {
                    "bg-surface-1 text-primary shadow-raised-100": currentTheme === option.value,
                  })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="pt-1">
          <CustomMenu.MenuItem className={ITEM} onClick={() => void handleSignOut()}>
            <LogOut className="size-3.5 shrink-0" />
            {t("sign_out")}
          </CustomMenu.MenuItem>
        </div>
      </CustomMenu>
    </>
  );
});

export function SidebarFooter() {
  return (
    <div className="border-t border-ink-border px-2 py-2">
      <AccountMenu variant="chip" />
    </div>
  );
}
