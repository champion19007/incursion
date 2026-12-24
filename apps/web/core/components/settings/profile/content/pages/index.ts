/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// plane imports
import type { TProfileSettingsTabs } from "@plane/types";
import { AiProfileSettings } from "./ai";
import { APITokensProfileSettings } from "./api-tokens";
import { GeneralProfileSettings } from "./general";
import { NotificationsProfileSettings } from "./notifications";
import { PreferencesProfileSettings } from "./preferences";
import { SecurityProfileSettings } from "./security";

export const PROFILE_SETTINGS_PAGES_MAP: Record<TProfileSettingsTabs, React.FC> = {
  general: GeneralProfileSettings,
  preferences: PreferencesProfileSettings,
  notifications: NotificationsProfileSettings,
  security: SecurityProfileSettings,
  ai: AiProfileSettings,
  "api-tokens": APITokensProfileSettings,
};
