/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Home: which panels a person shows, and in which part of the page. Free of components so it can be
// tested on its own.

import { Activity, CalendarClock, CircleDot, History, Link2, ListChecks, Rocket } from "lucide-react";
import type { TArrangement } from "@/components/common/arrange";
import type { TPart } from "@/components/common/arrange-box";

export type THomePanel =
  | "open_work"
  | "checklist"
  | "upcoming_due"
  | "activity"
  | "getting_started"
  | "quick_links"
  | "recents";

/** Every panel; `area` is where it goes when someone adds it: 0 across the top, then the columns. */
export const HOME_PANELS: TPart<THomePanel>[] = [
  { key: "open_work", label: "My open work", hint: "What is assigned to you", icon: CircleDot, area: 1 },
  { key: "checklist", label: "My checklist items", hint: "Checklist steps you own", icon: ListChecks, area: 2 },
  { key: "upcoming_due", label: "Upcoming due dates", hint: "Your work due soon", icon: CalendarClock, area: 2 },
  { key: "activity", label: "Activity", hint: "What changed, comments and mentions", icon: Activity, area: 3 },
  { key: "getting_started", label: "Getting started", hint: "First steps in a new workspace", icon: Rocket, area: 0 },
  { key: "quick_links", label: "Quick links", hint: "Web pages you open often", icon: Link2, area: 1 },
  { key: "recents", label: "Recents", hint: "Work items, pages and projects you opened", icon: History, area: 2 },
];

/** The parts of Home: across the top, then up to three columns. */
export const HOME_AREAS = [
  { label: "Across the top", className: "md:col-span-3" },
  { label: "Left" },
  { label: "Middle" },
  { label: "Right" },
];

type THomeArrangement = TArrangement<THomePanel>;

/** The guide is on until the person hides it: someone new cannot know there is one to add. */
export const DEFAULT_HOME: THomeArrangement = [
  ["getting_started"],
  ["open_work"],
  ["checklist", "upcoming_due"],
  ["activity"],
];

/** A display preference, so it is kept per browser and per workspace rather than synced. */
export const panelsStorageKey = (slug: string) => `qwertyqas:home-panels:${slug}`;

/**
 * The saved arrangement, without unknown or repeated panels; the default when nothing valid is
 * saved. Before panels could be moved, only a flat list of the shown ones was saved: those go to
 * their usual places.
 */
export const parseHome = (raw: string | null | undefined): THomeArrangement => {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    // Not JSON: fall back to the default.
  }
  if (!Array.isArray(saved)) return DEFAULT_HOME;
  if (!saved.some(Array.isArray))
    return HOME_AREAS.map((_, area) =>
      HOME_PANELS.filter((panel) => panel.area === area && saved.includes(panel.key)).map((panel) => panel.key)
    );
  const left = new Set<unknown>(HOME_PANELS.map((panel) => panel.key));
  return HOME_AREAS.map((_, area) => {
    const keys: unknown = saved[area];
    return Array.isArray(keys) ? keys.filter((key): key is THomePanel => left.delete(key)) : [];
  });
};

/** How this person arranged Home in a workspace. */
export const readHome = (slug: string) => {
  try {
    return parseHome(globalThis.localStorage?.getItem(panelsStorageKey(slug)));
  } catch {
    return DEFAULT_HOME;
  }
};

/** Remembers how this person arranged Home. */
export const saveHome = (slug: string, home: THomeArrangement) => {
  try {
    globalThis.localStorage?.setItem(panelsStorageKey(slug), JSON.stringify(home));
  } catch {
    // Storage blocked: the choice holds until the page reloads.
  }
};
