/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// plane imports
import { PROJECT_SETTINGS, WORKSPACE_SETTINGS } from "@plane/constants";
import type { EUserProjectRoles, EUserWorkspaceRoles, TProfileSettingsTabs } from "@plane/types";

// One settings menu in three groups. Each item points at a route that already exists:
// - account: /settings/profile/<tab> (outside the workspace)
// - workspace: /<slug><href>, with the workspace roles from WORKSPACE_SETTINGS
// - project: /<slug>/settings/projects/<projectId><href>, with the project roles from PROJECT_SETTINGS
export type TSettingsNavItem =
  | { key: string; label: string; scope: "account"; href: string }
  | { key: string; label: string; scope: "workspace"; href: string; access: EUserWorkspaceRoles[] }
  | { key: string; label: string; scope: "project"; href: string; access: EUserProjectRoles[] };

export type TSettingsNavGroup = { key: string; label: string; items: TSettingsNavItem[] };

const account = (key: TProfileSettingsTabs, label: string): TSettingsNavItem => ({
  key: `account-${key}`,
  label,
  scope: "account",
  href: `/settings/profile/${key}`,
});

const workspace = (key: keyof typeof WORKSPACE_SETTINGS, label: string): TSettingsNavItem => ({
  key: `workspace-${key}`,
  label,
  scope: "workspace",
  href: WORKSPACE_SETTINGS[key].href,
  access: WORKSPACE_SETTINGS[key].access,
});

const project = (key: keyof typeof PROJECT_SETTINGS, label: string): TSettingsNavItem => ({
  key: `project-${key}`,
  label,
  scope: "project",
  href: PROJECT_SETTINGS[key].href,
  access: PROJECT_SETTINGS[key].access,
});

export const SETTINGS_NAV_GROUPS: TSettingsNavGroup[] = [
  {
    key: "account",
    label: "Your account",
    items: [
      account("general", "Profile"),
      account("preferences", "Preferences"),
      account("notifications", "Notifications"),
      account("security", "Security and sessions"),
      account("api-tokens", "API tokens"),
    ],
  },
  {
    key: "workspace",
    label: "Workspace",
    items: [
      workspace("general", "General"),
      workspace("members", "Members and invites"),
      workspace("imports", "Imports"),
      workspace("export", "Exports"),
      workspace("integrations", "Integrations"),
      workspace("webhooks", "Webhooks and API"),
      workspace("security", "Security, SSO and domains"),
      workspace("ai", "AI assistant"),
      workspace("audit-log", "Audit log"),
    ],
  },
  {
    key: "features",
    label: "Features and workflow",
    items: [
      project("features_cycles", "Project features"),
      project("automations", "Automations"),
      workspace("labels", "Labels"),
      project("states", "States and workflows"),
      project("estimates", "Estimates"),
      project("templates", "Templates"),
    ],
  },
];

/** Full path with a trailing slash; project items need a project. */
export const getSettingsNavHref = (item: TSettingsNavItem, workspaceSlug: string, projectId?: string) => {
  if (item.scope === "account") return `${item.href}/`;
  if (item.scope === "workspace") return `/${workspaceSlug}${item.href}/`;
  return `/${workspaceSlug}/settings/projects/${projectId}${item.href}/`;
};
