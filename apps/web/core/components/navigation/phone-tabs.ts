// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { LucideIcon } from "lucide-react";
import { Bell, FolderKanban, Home, UserRound } from "lucide-react";

/** One destination in the phone tab bar. Search is always added after these by the bar itself. */
export type TPhoneTab = {
  key: string;
  label: string;
  icon: LucideIcon;
  href: string;
  /** Whether the current page belongs to this tab, so it shows as selected. */
  isActive: (pathname: string) => boolean;
};

/**
 * The tabs a phone shows along the bottom, left to right. A phone has room for about four plus
 * Search, so each slot is a choice about what people do most on a phone.
 */
export const phoneTabs = (slug: string, userId: string | undefined): TPhoneTab[] => {
  const base = `/${slug}`;
  // What people do on a phone: glance at the day (Home), work through their own items, triage the
  // inbox, and jump into a project. Search is added last by the bar. Five slots fit a 320px phone.
  const tab = (key: string, label: string, icon: LucideIcon, path: string, exact = false): TPhoneTab => ({
    key,
    label,
    icon,
    href: `${base}${path}`,
    isActive: (p) => (exact ? p === `${base}${path}` || p === base : p.startsWith(`${base}${path}`)),
  });
  return [
    tab("home", "Home", Home, "/", true),
    // Needs the person's id; until it has loaded the bar shows the other tabs.
    // It opens on the list to work through, not on the numbers about it.
    ...(userId
      ? [
          {
            ...tab("your-work", "My work", UserRound, `/profile/${userId}`),
            href: `${base}/profile/${userId}/assigned`,
          },
        ]
      : []),
    tab("inbox", "Inbox", Bell, "/notifications/"),
    tab("projects", "Projects", FolderKanban, "/projects/"),
  ];
};

/** "/demo/projects/p1/issues/" -> ["projects", "p1", "issues"]. */
const pageParts = (pathname: string) => pathname.split("/").filter(Boolean).slice(1);

/** Where the back arrow goes; undefined on the top-level pages (some open on a tab), which show the menu instead. */
export const phoneParent = (pathname: string): string | undefined => {
  const slug = pathname.split("/")[1];
  const [section, id, feature, item] = pageParts(pathname);
  if (!section || !id || ["profile", "analytics"].includes(section)) return undefined;
  if (section === "browse") return `/${slug}/projects/`;
  if (section !== "projects") return `/${slug}/${section}/`;
  if (!item) return `/${slug}/projects/`;
  // Archives has no page of its own above its lists.
  return `/${slug}/projects/${id}/${feature === "archives" ? "issues" : feature}/`;
};

/** A project's own lists (work items, cycles, ...), which share one row of tabs. */
export const isProjectListPage = (pathname: string) => {
  const parts = pageParts(pathname);
  return parts[0] === "projects" && parts.length === 3;
};

/** Pages with the round create button; it would cover the composer or editor on the others. */
export const showsPhoneCreate = (pathname: string) => {
  const [section, id, feature, item] = pageParts(pathname);
  if (!section || section === "profile") return true;
  if (section !== "projects" || id === "archives") return false;
  return !id || ["issues", "cycles", "modules", "views"].includes(feature) || (feature === "pages" && !item);
};

/** Home and the pages without a title bar of their own: they get the workspace's bar, which has the menu. */
export const showsWorkspaceBar = (pathname: string) => {
  const [section, id] = pageParts(pathname);
  if (section === "docs") return id !== "pages";
  return !section || ["agent", "customers", "insights", "initiatives", "portfolio", "reviews"].includes(section);
};
