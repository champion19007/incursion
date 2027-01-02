// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { LucideIcon } from "lucide-react";
import { Bell, Home, UserRound } from "lucide-react";

/** One destination in the phone's bar. The menu always comes after these. */
export type TPhoneTab = {
  key: string;
  label: string;
  icon: LucideIcon;
  href: string;
  /** Whether the current page belongs to this tab, so it shows as selected. */
  isActive: (pathname: string) => boolean;
};

/** The places in a phone's bar, left to right: what people open most. The menu beside them has the rest. */
export const phoneTabs = (slug: string, userId: string | undefined): TPhoneTab[] => {
  const base = `/${slug}`;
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
  ];
};

/** "/demo/projects/p1/issues/" -> ["projects", "p1", "issues"]. */
const pageParts = (pathname: string) => pathname.split("/").filter(Boolean).slice(1);

/** Where the back arrow goes; undefined on the top-level pages (some open on a tab). */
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

/** Home and the pages without a title bar of their own: they get the workspace's bar. */
export const showsWorkspaceBar = (pathname: string) => {
  const [section, id] = pageParts(pathname);
  if (section === "docs") return id !== "pages";
  return !section || ["agent", "customers", "insights", "initiatives", "portfolio", "reviews"].includes(section);
};
