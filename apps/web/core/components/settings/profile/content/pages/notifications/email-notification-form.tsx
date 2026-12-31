/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { observer } from "mobx-react";
import { Controller, useForm } from "react-hook-form";
import { useTranslation } from "@incursion/i18n";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { IUserEmailNotificationSettings } from "@incursion/types";
import { ToggleSwitch } from "@incursion/ui";
// components
import { SettingsControlItem } from "@/components/settings/control-item";
import { SETTINGS_CARD } from "@/components/settings/section";
// services
import { UserService } from "@/services/user.service";

type Props = {
  data: IUserEmailNotificationSettings;
};

/** Each is also its text: `title` and `title_description` in the translations. */
const ROWS: { key: keyof IUserEmailNotificationSettings; title: string; className?: string }[] = [
  { key: "property_change", title: "property_changes" },
  { key: "state_change", title: "state_change" },
  { key: "issue_completed", title: "issue_completed", className: "pl-9" },
  { key: "comment", title: "comments" },
  { key: "mention", title: "mentions" },
];

// services
const userService = new UserService();

export const NotificationsProfileSettingsForm = observer(function NotificationsProfileSettingsForm(props: Props) {
  const { data } = props;
  // translation
  const { t } = useTranslation();
  // form data
  const { control, reset, resetField } = useForm<IUserEmailNotificationSettings>({
    defaultValues: {
      ...data,
    },
  });

  const handleSettingChange = async (key: keyof IUserEmailNotificationSettings, value: boolean) => {
    try {
      await userService.updateCurrentUserEmailNotificationSettings({
        [key]: value,
      });
    } catch {
      // The switch goes back to what is saved.
      resetField(key, { defaultValue: !value });
      setToast({
        title: t("error"),
        type: TOAST_TYPE.ERROR,
        message: t("failed_to_update_email_notification_setting"),
      });
    }
  };

  useEffect(() => {
    reset(data);
  }, [reset, data]);

  return (
    <div className={SETTINGS_CARD}>
      {ROWS.map(({ key, title, className }) => (
        <SettingsControlItem
          key={key}
          className={className}
          title={t(title)}
          description={t(`${title}_description`)}
          toggle
          control={
            <Controller
              control={control}
              name={key}
              render={({ field: { value, onChange } }) => (
                <ToggleSwitch
                  value={value}
                  onChange={(on) => {
                    onChange(on);
                    void handleSettingChange(key, on);
                  }}
                  size="md"
                />
              )}
            />
          }
        />
      ))}
    </div>
  );
});
