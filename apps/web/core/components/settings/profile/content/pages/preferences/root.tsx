/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { useTranslation } from "@plane/i18n";
// components
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsSection } from "@/components/settings/section";
// hooks
import { useUserProfile } from "@/hooks/store/user";
import { ReportChartsSetting } from "@/components/insights/chart-picker";
// local imports
import { ProfileSettingsDefaultPreferencesList } from "./default-list";
import { ProfileSettingsLanguageAndTimezonePreferencesList } from "./language-and-timezone-list";
import { LayoutSetting } from "./layout-setting";
import { ShortcutModeSetting } from "./shortcut-mode-setting";

export const PreferencesProfileSettings = observer(function PreferencesProfileSettings() {
  const { t } = useTranslation();
  // hooks
  const { data: userProfile } = useUserProfile();

  if (!userProfile) return null;

  return (
    <div className="size-full">
      <SettingsHeading
        title={t("account_settings.preferences.heading")}
        description={t("account_settings.preferences.description")}
      />
      <LayoutSetting />
      <ProfileSettingsDefaultPreferencesList />
      <SettingsSection title={t("language_and_time")}>
        <ProfileSettingsLanguageAndTimezonePreferencesList />
      </SettingsSection>
      <ShortcutModeSetting />
      <ReportChartsSetting />
    </div>
  );
});
