/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { ProjectPageService } from "@/services/page/project-page.service";

const pageService = new ProjectPageService();

/** Every doc in the workspace's projects (one list for the Docs panel, Home and Library). */
export const useWorkspaceDocs = (workspaceSlug: string) =>
  useSWR(workspaceSlug ? ["workspace-docs", workspaceSlug] : null, () =>
    pageService.fetchWorkspacePages(workspaceSlug)
  );

export const docHref = (workspaceSlug: string, page: { id?: string; project_ids?: string[] }) =>
  `/${workspaceSlug}/projects/${page.project_ids?.[0] ?? ""}/pages/${page.id ?? ""}`;

export { pageService };

export const collectionHref = (workspaceSlug: string, projectId: string) =>
  `/${workspaceSlug}/docs/collections/${projectId}`;
