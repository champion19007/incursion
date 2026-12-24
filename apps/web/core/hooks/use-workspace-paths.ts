/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams, usePathname } from "next/navigation";

/** Docs owns the workspace Docs pages and every project's pages and Goals & ideas. */
export const isDocsPathname = (pathname: string, workspaceSlug: string) =>
  pathname.startsWith(`/${workspaceSlug}/docs`) || /\/projects\/[^/]+\/(pages|planning)(\/|$)/.test(pathname);

/** Which part of the app rail a workspace path belongs to. */
export const useWorkspacePaths = () => {
  const { workspaceSlug } = useParams();
  const pathname = usePathname();
  const slug = workspaceSlug?.toString() ?? "";

  const isSettingsPath = pathname.includes(`/${slug}/settings`);
  const isDocsPath = isDocsPathname(pathname, slug);
  const isAgentPath = pathname.startsWith(`/${slug}/agent`);
  const isNotificationsPath = pathname.includes(`/${slug}/notifications`);
  const isReviewsPath = pathname.startsWith(`/${slug}/reviews`);
  const isProjectsPath =
    pathname.includes(`/${slug}/`) &&
    !isDocsPath &&
    !isAgentPath &&
    !isSettingsPath &&
    !isNotificationsPath &&
    !isReviewsPath;

  return { isSettingsPath, isDocsPath, isAgentPath, isProjectsPath, isNotificationsPath, isReviewsPath };
};
