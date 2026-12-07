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
    ...(userId ? [tab("your-work", "My work", UserRound, `/profile/${userId}`)] : []),
    tab("inbox", "Inbox", Bell, "/notifications/"),
    tab("projects", "Projects", FolderKanban, "/projects/"),
  ];
};
