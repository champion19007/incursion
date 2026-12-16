/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { LucideIcon } from "lucide-react";
import { FileStack, LayoutGrid, Rows3, Timer, Users, Zap } from "lucide-react";
// plane imports
import type { ISvgIcons } from "@plane/propel/icons";
import { EstimatePropertyIcon, LabelPropertyIcon, StatePropertyIcon } from "@plane/propel/icons";
import type { TProjectSettingsTabs } from "@plane/types";
// components
import { SettingIcon } from "@/components/icons/attachment";

export const PROJECT_SETTINGS_ICONS: Record<TProjectSettingsTabs, LucideIcon | React.FC<ISvgIcons>> = {
  general: SettingIcon,
  members: Users,
  features: LayoutGrid,
  states: StatePropertyIcon,
  labels: LabelPropertyIcon,
  sections: Rows3,
  estimates: EstimatePropertyIcon,
  automations: Zap,
  templates: FileStack,
  slas: Timer,
};
