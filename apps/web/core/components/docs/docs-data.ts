/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TPage } from "@plane/types";

export type TDocsTab = "all" | "recent" | "favorites" | "shared" | "private" | "archived";

export const DOCS_TABS: { key: TDocsTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "recent", label: "Recent" },
  { key: "favorites", label: "Favorites" },
  { key: "shared", label: "Shared" },
  { key: "private", label: "Private" },
  { key: "archived", label: "Archived" },
];

export const docsTabOf = (value: string | null): TDocsTab =>
  DOCS_TABS.some((tab) => tab.key === value) ? (value as TDocsTab) : "all";

const PRIVATE = 1;
const updatedAt = (page: TPage) => new Date(page.updated_at ?? 0).getTime();

/**
 * The docs a Library tab lists. Private docs are yours; Shared are someone else's private docs
 * that were shared with you. Archived docs show only under Archived.
 */
export const docsForTab = (pages: TPage[], tab: TDocsTab, userId: string | undefined): TPage[] => {
  if (tab === "archived") return pages.filter((page) => page.archived_at);
  const live = pages.filter((page) => !page.archived_at);
  if (tab === "recent")
    // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
    return [...live].sort((a, b) => updatedAt(b) - updatedAt(a)).slice(0, 20);
  if (tab === "favorites") return live.filter((page) => page.is_favorite);
  if (tab === "private") return live.filter((page) => page.access === PRIVATE && page.owned_by === userId);
  if (tab === "shared") return live.filter((page) => page.access === PRIVATE && page.owned_by !== userId);
  return live;
};
