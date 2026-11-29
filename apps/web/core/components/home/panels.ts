/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Home: which panels a person shows, and how the shown ones fall into columns. Free of React so
// it can be tested on its own.

export type THomePanel =
  | "open_work"
  | "checklist"
  | "upcoming_due"
  | "activity"
  | "getting_started"
  | "quick_links"
  | "recents"
  | "stickies";

/** Every panel, in the order the Customize list and the columns use. */
export const HOME_PANELS: { key: THomePanel; label: string }[] = [
  { key: "open_work", label: "My open work" },
  { key: "checklist", label: "My checklist items" },
  { key: "upcoming_due", label: "Upcoming due dates" },
  { key: "activity", label: "Activity" },
  { key: "getting_started", label: "Getting started" },
  { key: "quick_links", label: "Quick links" },
  { key: "recents", label: "Recents" },
  { key: "stickies", label: "Stickies" },
];

// Getting started is opt-in (Customize); the default is the four My work panels.
export const DEFAULT_PANELS: THomePanel[] = ["open_work", "checklist", "upcoming_due", "activity"];

const KEYS = HOME_PANELS.map((panel) => panel.key);

/** A display preference, so it is kept per browser and per workspace rather than synced. */
export const panelsStorageKey = (slug: string) => `qwertyqas:home-panels:${slug}`;

/** The saved choice, in panel order, or the default when nothing valid is saved. */
export const parsePanels = (raw: string | null | undefined): THomePanel[] => {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (Array.isArray(saved)) return KEYS.filter((key) => saved.includes(key));
  } catch {
    // Not JSON: fall back to the default.
  }
  return DEFAULT_PANELS;
};

export const readPanels = (slug: string) => {
  try {
    return parsePanels(globalThis.localStorage?.getItem(panelsStorageKey(slug)));
  } catch {
    return DEFAULT_PANELS;
  }
};

export const savePanels = (slug: string, panels: THomePanel[]) => {
  try {
    globalThis.localStorage?.setItem(panelsStorageKey(slug), JSON.stringify(panels));
  } catch {
    // Storage blocked: the choice holds until the page reloads.
  }
};

/** Shows `key` or hides it, keeping panel order. */
export const togglePanel = (panels: THomePanel[], key: THomePanel) =>
  panels.includes(key) ? panels.filter((other) => other !== key) : KEYS.filter((k) => k === key || panels.includes(k));

/** The column each panel left of Activity prefers: My open work's, or the checklist's. */
const COLUMN_OF: Partial<Record<THomePanel, 0 | 1>> = {
  open_work: 0,
  quick_links: 0,
  stickies: 0,
  checklist: 1,
  upcoming_due: 1,
  recents: 1,
};

/**
 * Getting started on top, then up to two columns of panels and Activity as the last column.
 * When one preferred column is empty, the other is split in two so the space is still used.
 */
export const homeLayout = (shown: THomePanel[]) => {
  const main = KEYS.filter((key) => COLUMN_OF[key] !== undefined && shown.includes(key));
  let columns = [0, 1].map((column) => main.filter((key) => COLUMN_OF[key] === column)).filter((c) => c.length > 0);
  if (columns.length === 1 && main.length > 1) {
    const half = Math.ceil(main.length / 2);
    columns = [main.slice(0, half), main.slice(half)];
  }
  const activity = shown.includes("activity");
  return {
    gettingStarted: shown.includes("getting_started"),
    columns,
    activity,
    /** Columns on the widest screens, Activity included. */
    columnCount: columns.length + (activity ? 1 : 0),
  };
};
