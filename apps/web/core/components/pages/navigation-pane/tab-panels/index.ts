/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export type TPageNavigationPaneTab = "outline" | "info" | "assets" | "comments" | "analytics";

type TTab = {
  key: TPageNavigationPaneTab;
  i18n_label: string;
  /** Shown as is, for tabs without a translation yet. */
  label?: string;
};

export const PAGE_NAVIGATION_PANE_TABS_LIST: Record<TPageNavigationPaneTab, TTab> = {
  outline: {
    key: "outline",
    i18n_label: "page_navigation_pane.tabs.outline.label",
  },
  info: {
    key: "info",
    i18n_label: "page_navigation_pane.tabs.info.label",
  },
  assets: {
    key: "assets",
    i18n_label: "page_navigation_pane.tabs.assets.label",
  },
  comments: {
    key: "comments",
    i18n_label: "page_navigation_pane.tabs.comments.label",
  },
  analytics: {
    key: "analytics",
    i18n_label: "",
    label: "Analytics",
  },
};

export const ORDERED_PAGE_NAVIGATION_TABS_LIST: TTab[] = [
  PAGE_NAVIGATION_PANE_TABS_LIST.outline,
  PAGE_NAVIGATION_PANE_TABS_LIST.info,
  PAGE_NAVIGATION_PANE_TABS_LIST.assets,
  PAGE_NAVIGATION_PANE_TABS_LIST.comments,
  PAGE_NAVIGATION_PANE_TABS_LIST.analytics,
];
