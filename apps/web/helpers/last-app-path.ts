// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

const KEY = "last_app_path";

/** Remembers the page someone was on, so "Back to app" in Settings returns there. */
export const saveLastAppPath = (path: string) => sessionStorage.setItem(KEY, path);

/** That page, or the workspace's Home when there is none in this workspace. */
export const getLastAppPath = (workspaceSlug: string) => {
  const path = sessionStorage.getItem(KEY);
  return path?.startsWith(`/${workspaceSlug}/`) ? path : `/${workspaceSlug}/`;
};
