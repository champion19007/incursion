// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/** The page "All work" opens: every work item in the workspace. */
export const ALL_WORK_HREF = "/workspace-views/all-issues/";

/** Views and All work open the same page; All work owns it, Views lights up for the other workspace views. */
export const isViewsActive = (pathname: string) =>
  pathname.includes("/workspace-views/") && !pathname.includes("/workspace-views/all-issues");

export const isAllWorkActive = (pathname: string) => pathname.includes("/workspace-views/all-issues");

/** The count beside "Pinned": pinned things, not the folders holding them. */
export const pinnedCount = (favorites: readonly { is_folder?: boolean }[]) =>
  favorites.filter((favorite) => !favorite.is_folder).length;
