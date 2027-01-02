// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The account menu: the one way into settings. A chip at the foot of the sidebar,
// and an avatar in the top bar on phones, where the sidebar is hidden.

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Blocks, ChevronsUpDown, Keyboard, LogOut, Search, Settings, ToggleRight, UserPlus } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel, WORKSPACE_SETTINGS } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { Avatar, CustomMenu } from "@incursion/ui";
import { cn, getFileURL, joinUrlPath } from "@incursion/utils";
// components
import { InvitePeopleModal } from "@/components/workspace/invite/invite-people";
// hooks
import { useAppTheme } from "@/hooks/store/use-app-theme";
import { useProject } from "@/hooks/store/use-project";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useUser, useUserPermissions, useUserProfile } from "@/hooks/store/user";
import { useIsPhone } from "@/hooks/use-is-phone";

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
      {canInvite && <InvitePeopleModal isOpen={isInviteOpen} onClose={() => setIsInviteOpen(false)} />}
      <CustomMenu
        className={cn({ "w-full": variant === "chip" })}
        customButtonClassName={cn({ "w-full": variant === "chip" })}
        customButton={
          variant === "chip" ? (
            <span className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-layer-transparent-hover">
              {avatar(24)}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-13 font-medium text-primary">{currentUser?.display_name}</span>
                <span className="block truncate text-11 text-tertiary">{currentUser?.email}</span>
              </span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-tertiary" />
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
              onClick={() => router.push(joinUrlPath(slug, WORKSPACE_SETTINGS.integrations.href))}
            >
              <Blocks className="size-3.5 shrink-0" />
              Integrations
            </CustomMenu.MenuItem>
          )}
          {canInvite && (
            <CustomMenu.MenuItem className={ITEM} onClick={() => setIsInviteOpen(true)}>
              <UserPlus className="size-3.5 shrink-0" />
              Invite people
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
            <fieldset aria-label="Theme" className="flex rounded-md bg-layer-1 p-0.5">
              {THEMES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={currentTheme === option.value}
                  onClick={() => changeTheme(option.value)}
                  className={cn("rounded px-1.5 py-0.5 text-11 font-medium text-tertiary hover:text-primary", {
                    "bg-surface-1 text-primary shadow-raised-100 dark:bg-layer-3": currentTheme === option.value,
                  })}
                >
                  {option.label}
                </button>
              ))}
            </fieldset>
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

export const SidebarFooter = observer(function SidebarFooter() {
  const { togglePowerKModal } = usePowerK();
  const { toggleSidebar } = useAppTheme();
  // The foot of a phone's menu, beside the create button, which keeps its corner (phone-tab-bar.tsx).
  if (useIsPhone())
    return (
      <div className="flex h-14 shrink-0 items-center gap-2 pr-[calc(0.75rem+var(--create))] pl-3">
        <AccountMenu variant="avatar" />
        <button
          type="button"
          data-tour="search"
          onClick={() => {
            toggleSidebar(true);
            togglePowerKModal(true);
          }}
          className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-layer-transparent-hover px-4 text-14 text-secondary active:bg-layer-transparent-active"
        >
          <Search className="size-4.5 shrink-0" />
          Search
        </button>
      </div>
    );
  return (
    <div className="border-t border-subtle px-2 py-2">
      <AccountMenu variant="chip" />
    </div>
  );
});
