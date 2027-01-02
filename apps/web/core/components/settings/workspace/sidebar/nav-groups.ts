/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { PROJECT_SETTINGS, WORKSPACE_SETTINGS } from "@incursion/constants";
import type {
  EUserProjectRoles,
  EUserWorkspaceRoles,
  TProfileSettingsTabs,
  TProjectSettingsTabs,
  TWorkspaceSettingsTabs,
} from "@incursion/types";

// One settings menu in four groups. Each item points at a route that already exists:
// - account: /<slug>/settings/account/<tab> (the same pages as /settings/profile/<tab>)
// - workspace: /<slug><href>, with the workspace roles from WORKSPACE_SETTINGS
// - project: /<slug>/settings/projects/<projectId><href>, with the project roles from PROJECT_SETTINGS
// `keywords` are what is on the page, so searching "theme" finds Preferences.
type TBase = { key: string; label: string; keywords: string; href: string };
export type TSettingsNavItem =
  | (TBase & { scope: "account"; tab: TProfileSettingsTabs })
  | (TBase & { scope: "workspace"; tab: TWorkspaceSettingsTabs; access: EUserWorkspaceRoles[] })
  | (TBase & { scope: "project"; tab: TProjectSettingsTabs; access: EUserProjectRoles[] });

export type TSettingsNavGroup = { key: string; label: string; items: TSettingsNavItem[] };

const account = (tab: TProfileSettingsTabs, label: string, keywords: string): TSettingsNavItem => ({
  key: `account-${tab}`,
  label,
  keywords,
  scope: "account",
  tab,
  href: `/settings/account/${tab}`,
});

const workspace = (tab: TWorkspaceSettingsTabs, label: string, keywords: string): TSettingsNavItem => ({
  key: `workspace-${tab}`,
  label,
  keywords,
  scope: "workspace",
  tab,
  href: WORKSPACE_SETTINGS[tab].href,
  access: WORKSPACE_SETTINGS[tab].access,
});

const project = (tab: TProjectSettingsTabs, label: string, keywords: string): TSettingsNavItem => ({
  key: `project-${tab}`,
  label,
  keywords,
  scope: "project",
  tab,
  href: PROJECT_SETTINGS[tab].href,
  access: PROJECT_SETTINGS[tab].access,
});

export const SETTINGS_NAV_GROUPS: TSettingsNavGroup[] = [
  {
    key: "account",
    label: "Account",
    items: [
      account("general", "Profile", "name photo avatar cover email deactivate"),
      account(
        "preferences",
        "Preferences",
        "theme dark light layout size home motion shortcuts language timezone week"
      ),
      account("notifications", "Notifications", "email desktop mentions comments"),
      account("security", "Security and sessions", "password sign out devices"),
      account("ai", "AI agent", "key model claude anthropic openai gpt google gemini assistant"),
      account("api-tokens", "API tokens", "key mcp developer"),
    ],
  },
  {
    key: "workspace",
    label: "Workspace",
    items: [
      workspace("general", "General", "name logo url company size timezone default layout ownership transfer delete"),
      workspace("members", "Members and invites", "people users roles admin guest"),
      workspace("security", "Security, SSO and domains", "join email domain single sign-on scim ip address two-factor"),
      workspace("roles", "Roles", "permissions custom limit"),
      workspace("audit-log", "Audit log", "history changes who"),
      workspace("webhooks", "Webhooks and API", "developer events url"),
      workspace("imports", "Imports", "trello jira asana pivotal csv github"),
      workspace("export", "Exports", "download data csv"),
      workspace("plan", "Plan", "pro license key billing payment upgrade"),
    ],
  },
  {
    key: "features",
    label: "Features",
    items: [
      workspace("integrations", "Integrations", "github gitlab gitea slack discord teams apps"),
      workspace("agent", "AI agent instructions", "skills prompts assistant guide rules"),
      workspace("labels", "Labels for every project", "tags shared"),
      workspace("workflows", "Workflows", "states status"),
    ],
  },
  {
    key: "project",
    label: "Project",
    items: [
      project("general", "General", "name description id cover due date export archive delete"),
      project("members", "Members", "people roles lead assignee"),
      project("features", "Features", "cycles pages intake views agile goals ideas budget costs"),
      project("automations", "Automations", "rules recipes schedule archive close"),
      project("states", "States and workflows", "status backlog"),
      project("labels", "Labels", "tags"),
      project("sections", "Sections", "group"),
      project("estimates", "Estimates", "points"),
      project("templates", "Templates", "recurring repeat"),
      project("slas", "SLAs", "response time targets priority hours"),
    ],
  },
];

/** Whether every word typed in the settings search is in the item's group, name or keywords. */
export const matchesSettingsSearch = (group: TSettingsNavGroup, item: TSettingsNavItem, query: string) => {
  const text = `${group.label} ${item.label} ${item.keywords}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
};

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
