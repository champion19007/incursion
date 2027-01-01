// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Your account (profile, preferences, notifications…) inside the one settings menu,
// next to the workspace and project pages. /settings/profile/<tab> sends people here.

import { observer } from "mobx-react";
import { Navigate } from "react-router";
import { PROFILE_SETTINGS, PROFILE_SETTINGS_TABS } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import type { TProfileSettingsTabs } from "@incursion/types";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { PROFILE_SETTINGS_PAGES_MAP } from "@/components/settings/profile/content/pages";
import { useUser } from "@/hooks/store/user";
import type { Route } from "./+types/page";

function AccountSettingsPage({ params }: Route.ComponentProps) {
  const tab = params.profileTabId as TProfileSettingsTabs;
  const { data: currentUser } = useUser();
  const { t } = useTranslation();

  // An old or mistyped address.
  if (!PROFILE_SETTINGS_TABS.includes(tab)) return <Navigate to="../general/" relative="path" replace />;
  if (!currentUser)
    return (
      <div className="grid size-full place-items-center px-4">
        <LogoSpinner />
      </div>
    );

  const TabPage = PROFILE_SETTINGS_PAGES_MAP[tab];

  return (
    <SettingsContentWrapper>
      <PageHead title={`My account - ${t(PROFILE_SETTINGS[tab].i18n_label)}`} />
      <TabPage />
    </SettingsContentWrapper>
  );
}

export default observer(AccountSettingsPage);
