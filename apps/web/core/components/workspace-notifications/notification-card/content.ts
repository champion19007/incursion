/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { replaceUnderscoreIfSnakeCase } from "@incursion/utils";
import type { TNotificationContentMap } from "@/components/workspace-notifications/sidebar/notification-card/content";

// Additional notification content map for CE (empty - EE extends this)
export const ADDITIONAL_NOTIFICATION_CONTENT_MAP: TNotificationContentMap = {
  // "SLA missed: Urgent: within 4 hours" (server alerts, Project settings > SLAs).
  sla: ({ verb, newValue }) => ({
    action: verb === "breached" ? "missed:" : "at risk:",
    value: newValue,
    showConnector: false,
  }),
  // "Agent needs your approval" (the AI agent on a work item).
  agent: ({ verb }) => ({
    action:
      verb === "waiting" ? "needs your approval" : verb === "done" ? "finished its work" : "stopped before it finished",
    value: null,
    showConnector: false,
  }),
  // "Ann asks approval for Done" (Project settings > States, approval steps).
  approval: ({ newValue }) => ({ action: "asks approval for", value: newValue, showConnector: false }),
};

// Fallback action renderer for fields not in the map
export const renderAdditionalAction = (notificationField: string, verb: string | undefined) => {
  const baseAction = !["comment", "archived_at"].includes(notificationField) ? verb : "";
  return `${baseAction} ${replaceUnderscoreIfSnakeCase(notificationField)}`;
};

// Fallback value renderer for fields not in the map
export const renderAdditionalValue = (
  _notificationField: string | undefined,
  newValue: string | undefined,
  _oldValue: string | undefined
) => newValue;

export const shouldShowConnector = (notificationField: string | undefined) =>
  ![
    "comment",
    "archived_at",
    "None",
    "assignees",
    "labels",
    "start_date",
    "target_date",
    "parent",
    "intake_request",
  ].includes(notificationField || "");
