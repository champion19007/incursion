/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TPage } from "@incursion/types";

export type TDocsTab = "collections" | "recent" | "favorites" | "shared" | "private" | "archived";

/** The Library's tabs. Archived docs live in the sidebar's Archives section instead. */
export const DOCS_TABS: { key: TDocsTab; label: string }[] = [
  { key: "collections", label: "Collections" },
  { key: "recent", label: "Recent" },
  { key: "favorites", label: "Favorites" },
  { key: "shared", label: "Shared" },
  { key: "private", label: "Private" },
];

/** The Docs tab named in the address, or the first one. */
export const docsTabOf = (value: string | null): TDocsTab =>
  DOCS_TABS.some((tab) => tab.key === value) ? (value as TDocsTab) : "collections";

const PRIVATE = 1;
/** When a doc last changed, for sorting. */
export const updatedAt = (page: TPage) => new Date(page.updated_at ?? 0).getTime();

/**
 * The docs a tab or sidebar section lists. Private docs are yours; Shared are someone else's private
 * docs shared with you. Archived docs show only under Archived; Collections lists every live doc.
 */
export const docsForTab = (pages: TPage[], tab: TDocsTab, userId: string | undefined): TPage[] => {
  if (tab === "archived") return pages.filter((page) => page.archived_at);
  const live = pages.filter((page) => !page.archived_at);
  if (tab === "recent")
    // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
    // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is newer than some browsers we support
    return [...live].sort((a, b) => updatedAt(b) - updatedAt(a)).slice(0, 20);
  if (tab === "favorites") return live.filter((page) => page.is_favorite);
  if (tab === "private") return live.filter((page) => page.access === PRIVATE && page.owned_by === userId);
  if (tab === "shared") return live.filter((page) => page.access === PRIVATE && page.owned_by !== userId);
  return live;
};

/** Docs that belong to no project, newest first; without private and archived ones. */
export const standaloneDocs = (pages: TPage[]): TPage[] =>
  // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
  pages
    .filter((page) => !page.archived_at && !page.project_ids?.length && page.access !== PRIVATE)
    // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is newer than some browsers we support
    .sort((a, b) => updatedAt(b) - updatedAt(a));

/** A collection is a project's pages: its live docs, newest first, and when one last changed. */
export type TCollection = { id: string; pages: TPage[]; lastActivity: number };

/** Projects as collections of docs. */
export const collectionsOf = (projectIds: string[], pages: TPage[]): TCollection[] => {
  // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
  // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is newer than some browsers we support
  const live = pages.filter((page) => !page.archived_at).sort((a, b) => updatedAt(b) - updatedAt(a));
  return projectIds.map((id) => {
    const own = live.filter((page) => page.project_ids?.[0] === id);
    return { id, pages: own, lastActivity: own.length ? updatedAt(own[0]) : 0 };
  });
};
