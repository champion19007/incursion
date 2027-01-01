// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import useSWR from "swr";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { ToggleSwitch } from "@incursion/ui";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SettingsSection } from "@/components/settings/section";
import { setDesktopNotifications } from "@/edge/desktop-notifications";
import { readPush, turnPushOff, turnPushOn } from "@/lib/push-notifications";
import { DesktopNotificationsToggle } from "./desktop-notifications-toggle";

const BLOCKED =
  "Your browser does not allow notifications for this site. Allow them in your browser's settings for this site (on an iPhone or iPad: Settings > Notifications > Incursion), then try again.";

/** Notifications on this device: pushed even with Incursion closed, or only from an open tab. */
export function DeviceNotifications() {
  const { data: push, mutate } = useSWR("push-notifications", readPush);
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const change = async (wanted: boolean) => {
    setSaving(true);
    try {
      if (wanted) {
        const allowed = await turnPushOn(push?.publicKey ?? "");
        setBlocked(!allowed);
        // Push covers what the open tab would show; both would show everything twice.
        if (allowed) await setDesktopNotifications(false);
      } else await turnPushOff();
    } catch {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Push notifications not changed",
        message:
          "Check your connection and try again. Some browsers, such as Brave, need push turned on in their settings.",
      });
    }
    await mutate();
    setSaving(false);
  };

  const available = push?.state === "on" || push?.state === "off";
  return (
    <SettingsSection title="This device" description="Each browser and phone has its own setting.">
      {push && push.state !== "hidden" && (
        <SettingsControlItem
          title="Push notifications"
          description={
            <>
              {push.state === "needs-home-screen" ? (
                <p>
                  On an iPhone or iPad (iOS 16.4 or later), first add Incursion to your Home Screen: tap Share, then Add
                  to Home Screen, and keep Open as Web App on. Then open Incursion from its icon, sign in and come back
                  here.
                </p>
              ) : push.state === "unsupported" ? (
                <p>
                  Not available in this browser. It needs a browser with web push, and Incursion opened at an https
                  address.
                </p>
              ) : (
                <p>
                  Get new inbox notifications even when Incursion is closed. The choices above apply here too. Signing
                  out turns this off.
                </p>
              )}
              {blocked && (
                <p role="alert" className="mt-1 text-danger-primary">
                  {BLOCKED}
                </p>
              )}
            </>
          }
          toggle={available}
          control={
            available && (
              <ToggleSwitch
                value={push.state === "on"}
                onChange={(value) => void change(value)}
                disabled={saving}
                label="Push notifications"
                size="md"
              />
            )
          }
        />
      )}
      {push?.state !== "on" && <DesktopNotificationsToggle />}
    </SettingsSection>
  );
}
