// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Your account (profile, preferences, notifications…) inside the one settings menu,
// next to the workspace and project pages. /settings/profile/<tab> sends people here.

import { observer } from "mobx-react";
import { PROFILE_SETTINGS, PROFILE_SETTINGS_TABS } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import type { TProfileSettingsTabs } from "@plane/types";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { PageHead } from "@/components/core/page-title";
import { SettingsTitle } from "@/components/settings/content-wrapper";
import { ProfileSettingsContent } from "@/components/settings/profile/content";
import { SettingsMobileNav } from "@/components/settings/mobile/nav";
import { WorkspaceSettingsSidebarRoot } from "@/components/settings/workspace/sidebar";
import { useUser } from "@/hooks/store/user";
import type { Route } from "./+types/page";

function AccountSettingsPage({ params }: Route.ComponentProps) {
  const tab = params.profileTabId as TProfileSettingsTabs;
  const { data: currentUser } = useUser();
  const { t } = useTranslation();

  if (!currentUser || !PROFILE_SETTINGS_TABS.includes(tab))
    return (
      <div className="grid size-full place-items-center px-4">
        <LogoSpinner />
      </div>
    );

  const label = t(PROFILE_SETTINGS[tab].i18n_label);

  return (
    <>
      <PageHead title={`My account - ${label}`} />
      <SettingsMobileNav hamburgerContent={WorkspaceSettingsSidebarRoot} activePath={label} />
      <div className="relative flex size-full">
        <div className="hidden h-full shrink-0 md:block">
          <WorkspaceSettingsSidebarRoot />
        </div>
        <div className="flex size-full min-w-0 flex-col overflow-hidden">
          <SettingsTitle />
          <div className="grow overflow-y-auto">
            <ProfileSettingsContent activeTab={tab} className="w-full max-w-225 px-page-x py-6 lg:px-8" />
          </div>
        </div>
      </div>
    </>
  );
}

export default observer(AccountSettingsPage);
