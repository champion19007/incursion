/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { observer } from "mobx-react";
import { useTranslation } from "@incursion/i18n";
// components
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { SettingsSection } from "@/components/settings/section";
// services
import { UserService } from "@/services/user.service";
// local imports
import { isEdgeBackend } from "@/edge/config";
import { DeviceNotifications } from "./device-notifications";
import { NotificationsProfileSettingsForm } from "./email-notification-form";

const userService = new UserService();

export const NotificationsProfileSettings = observer(function NotificationsProfileSettings() {
  const { t } = useTranslation();
  // fetching user email notification settings
  const { data, error, mutate } = useSWR("CURRENT_USER_EMAIL_NOTIFICATION_SETTINGS", () =>
    userService.currentUserEmailNotificationSettings()
  );

  return (
    <div className="size-full">
      <SettingsHeading
        title={t("account_settings.notifications.heading")}
        description={t("account_settings.notifications.description")}
      />
      <SettingsSection title="Email" description="What Incursion emails you about." card={false}>
        {data ? (
          <NotificationsProfileSettingsForm data={data} />
        ) : (
          <SettingsLoading error={error} onRetry={mutate} rows={5} />
        )}
      </SettingsSection>
      {isEdgeBackend && <DeviceNotifications />}
    </div>
  );
});
