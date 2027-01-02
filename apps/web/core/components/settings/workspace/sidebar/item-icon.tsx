/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { LucideIcon } from "lucide-react";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Building,
  CreditCard,
  Plug,
  Shield,
  Tag,
  UserCog,
  Users,
  Webhook,
  Workflow,
  ScrollText,
} from "lucide-react";
import { AgentIcon } from "@incursion/propel/icons";
import type { ISvgIcons } from "@incursion/propel/icons";
import type { TWorkspaceSettingsTabs } from "@incursion/types";

export const WORKSPACE_SETTINGS_ICONS: Record<TWorkspaceSettingsTabs, LucideIcon | React.FC<ISvgIcons>> = {
  general: Building,
  members: Users,
  export: ArrowUpToLine,
  webhooks: Webhook,
  security: Shield,
  imports: ArrowDownToLine,
  "audit-log": ScrollText,
  plan: CreditCard,
  roles: UserCog,
  labels: Tag,
  workflows: Workflow,
  agent: AgentIcon,
  integrations: Plug,
};
