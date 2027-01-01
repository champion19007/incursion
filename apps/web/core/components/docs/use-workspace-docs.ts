/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { docApi } from "@/components/pages/navigation-pane/tab-panels/doc-extras";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { ProjectPageService } from "@/services/page/project-page.service";

const pageService = new ProjectPageService();

/** Every doc in the workspace's projects (one list for the Docs panel, Home and Library). */
export const useWorkspaceDocs = (workspaceSlug: string) =>
  useSWR(workspaceSlug ? ["workspace-docs", workspaceSlug] : null, () =>
    pageService.fetchWorkspacePages(workspaceSlug)
  );

/** Whether this person may write docs (guests only read them), and the projects they may put one in. */
export const useNewDocPlaces = () => {
  const { allowPermissions } = useUserPermissions();
  const { joinedProjectIds, getProjectById } = useProject();
  return {
    canWrite: allowPermissions([EUserPermissions.ADMIN, EUserPermissions.MEMBER], EUserPermissionsLevel.WORKSPACE),
    collections: joinedProjectIds
      .map((id) => getProjectById(id))
      .filter((project) => project?.page_view && (project.member_role ?? 0) >= EUserPermissions.MEMBER),
  };
};

/** The address of a doc, in its project or in the workspace. */
export const docHref = (workspaceSlug: string, page: { id?: string; project_ids?: string[] }) => {
  const projectId = page.project_ids?.[0];
  return projectId
    ? `/${workspaceSlug}/projects/${projectId}/pages/${page.id ?? ""}`
    : `/${workspaceSlug}/docs/pages/${page.id ?? ""}`;
};

export { pageService };

/** The address of a project's docs. */
export const collectionHref = (workspaceSlug: string, projectId: string) =>
  `/${workspaceSlug}/docs/collections/${projectId}`;

/** Ids of the docs this person follows. The header's Follow button refreshes this key. */
export const useFollowedPages = (workspaceSlug: string) =>
  useSWR(workspaceSlug ? ["followed-pages", workspaceSlug] : null, async () => {
    const body = (await docApi(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/followed-pages`)) as {
      page_ids: string[];
    };
    return body.page_ids;
  });
