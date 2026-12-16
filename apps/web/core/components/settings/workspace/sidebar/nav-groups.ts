/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// plane imports
import { PROJECT_SETTINGS, WORKSPACE_SETTINGS } from "@plane/constants";
import type { EUserProjectRoles, EUserWorkspaceRoles, TProfileSettingsTabs } from "@plane/types";

// One settings menu in five groups, ordered like Shortcut. Each item points at a route that already exists:
// - account: /<slug>/settings/account/<tab> (the same pages as /settings/profile/<tab>)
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
  href: `/settings/account/${key}`,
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
    label: "My account",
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
    label: "Workspace settings",
    items: [
      workspace("general", "General"),
      workspace("members", "Members and invites"),
      workspace("imports", "Imports"),
      workspace("export", "Exports"),
      workspace("security", "Security and domains"),
    ],
  },
  {
    key: "features",
    label: "Workspace features",
    items: [
      workspace("integrations", "Integrations"),
      workspace("labels", "Labels for every project"),
      workspace("workflows", "Workflows"),
    ],
  },
  {
    key: "project",
    label: "Project settings",
    items: [
      project("general", "General"),
      project("members", "Members"),
      project("features", "Features"),
      project("automations", "Automations"),
      project("states", "States and workflows"),
      project("labels", "Labels"),
      project("sections", "Sections"),
      project("estimates", "Estimates"),
      project("templates", "Templates"),
      project("slas", "SLAs"),
    ],
  },
  {
    key: "developer",
    label: "Developer",
    items: [workspace("webhooks", "Webhooks and API")],
  },
];

/** Full path with a trailing slash; project items need a project. */
export const getSettingsNavHref = (item: TSettingsNavItem, workspaceSlug: string, projectId?: string) => {
  if (item.scope !== "project") return `/${workspaceSlug}${item.href}/`;
  return `/${workspaceSlug}/settings/projects/${projectId}${item.href}/`;
};

/** The menu label of the page at pathname, for the "Settings › Page" title: the longest matching link wins. */
export const getSettingsNavLabel = (pathname: string, workspaceSlug: string, projectId?: string) => {
  let best = { href: "", label: "" };
  // Links end in a slash; a typed address may not.
  const path = pathname.endsWith("/") ? pathname : `${pathname}/`;
  for (const item of SETTINGS_NAV_GROUPS.flatMap((group) => group.items)) {
    if (item.scope === "project" && !projectId) continue;
    const href = getSettingsNavHref(item, workspaceSlug, projectId);
    if (path.startsWith(href) && href.length > best.href.length) best = { href, label: item.label };
  }
  return best.label;
};
