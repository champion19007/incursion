/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useMemo } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { Folder, Library } from "lucide-react";
import { getButtonStyling } from "@incursion/propel/button";
import { PageIcon } from "@incursion/propel/icons";
import type {
  ICustomSearchSelectOption,
  TSearchEntityRequestPayload,
  TWebhookConnectionQueryParams,
} from "@incursion/types";
import { EFileAssetType } from "@incursion/types";
import { BreadcrumbNavigationSearchDropdown, Breadcrumbs, Header } from "@incursion/ui";
import { cn, getPageName } from "@incursion/utils";
import { BreadcrumbLink } from "@/components/common/breadcrumb-link";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { PageAccessIcon } from "@/components/common/page-access-icon";
import { SwitcherIcon, SwitcherLabel } from "@/components/common/switcher-label";
import { PageHead } from "@/components/core/page-title";
import { collectionHref, useWorkspaceDocs } from "@/components/docs/use-workspace-docs";
import { IssuePeekOverview } from "@/components/issues/peek-overview";
import type { TPageRootConfig, TPageRootHandlers } from "@/components/pages/editor/page-root";
import { PageRoot } from "@/components/pages/editor/page-root";
import { PageHeaderActions } from "@/components/pages/header/actions";
import { PageSyncingBadge } from "@/components/pages/header/syncing-badge";
import { useEditorConfig } from "@/hooks/editor";
import { EPageStoreType, usePage, usePageStore } from "@/hooks/store";
import { useEditorAsset } from "@/hooks/store/use-editor-asset";
import { useProject } from "@/hooks/store/use-project";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useAppRouter } from "@/hooks/use-app-router";
import { ProjectPageService, ProjectPageVersionService } from "@/services/page";
import { WorkspaceService } from "@/services/workspace.service";

const workspaceService = new WorkspaceService();
const projectPageService = new ProjectPageService();
const projectPageVersionService = new ProjectPageVersionService();

const storeType = EPageStoreType.PROJECT;

/** Breadcrumb header shared by project docs and standalone docs. */
export const DocDetailHeader = observer(function DocDetailHeader() {
  const router = useAppRouter();
  const { workspaceSlug, pageId, projectId } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const currentProjectId = projectId?.toString() ?? "";
  const { loader, getProjectById } = useProject();
  const { getPageById, getCurrentProjectPageIds } = usePageStore(storeType);
  const { data: workspaceDocs } = useWorkspaceDocs(currentProjectId ? "" : slug);
  const page = usePage({ pageId: pageId?.toString() ?? "", storeType });
  const currentProject = currentProjectId ? getProjectById(currentProjectId) : undefined;

  const projectPageIds = currentProjectId ? getCurrentProjectPageIds(currentProjectId) : [];
  const standalonePages = useMemo(
    () => (workspaceDocs ?? []).filter((item) => !item.project_ids?.length && !item.archived_at),
    [workspaceDocs]
  );

  const switcherOptions = (
    currentProjectId ? projectPageIds.map((id) => (id === pageId ? page : getPageById(id))) : standalonePages
  )
    .filter((item): item is NonNullable<typeof item> => item !== undefined)
    .map((item) => ({
      value: item.id ?? "",
      query: item.name ?? "",
      content: (
        <div className="flex items-center justify-between gap-2">
          <SwitcherLabel logo_props={item.logo_props} name={getPageName(item.name)} LabelIcon={PageIcon} />
          <PageAccessIcon {...item} />
        </div>
      ),
    })) as ICustomSearchSelectOption[];

  if (!page) return null;

  return (
    <Header>
      <Header.LeftItem>
        <div className="w-full min-w-0 overflow-hidden">
          <Breadcrumbs isLoading={loader === "init-loader"}>
            <Breadcrumbs.Item
              className="shrink-0"
              component={
                <BreadcrumbLink
                  label="Docs"
                  href={`/${slug}/docs`}
                  icon={<Library className="h-4 w-4 text-tertiary" />}
                  iconOnPhone
                />
              }
            />
            {currentProjectId && (
              <Breadcrumbs.Item
                className="hidden shrink-0 lg:flex"
                component={
                  <BreadcrumbLink
                    label={currentProject?.name ?? "Collection"}
                    href={collectionHref(slug, currentProjectId)}
                    icon={<Folder className="h-4 w-4 text-tertiary" />}
                  />
                }
              />
            )}
            <Breadcrumbs.Item
              className="min-w-0 flex-1"
              component={
                <BreadcrumbNavigationSearchDropdown
                  selectedItem={pageId?.toString() ?? ""}
                  navigationItems={switcherOptions}
                  onChange={(value: string) => {
                    router.push(
                      currentProjectId
                        ? `/${slug}/projects/${currentProjectId}/pages/${value}`
                        : `/${slug}/docs/pages/${value}`
                    );
                  }}
                  title={getPageName(page?.name)}
                  icon={
                    <Breadcrumbs.Icon>
                      <SwitcherIcon logo_props={page.logo_props} LabelIcon={PageIcon} size={16} />
                    </Breadcrumbs.Icon>
                  }
                  isLast
                />
              }
            />
          </Breadcrumbs>
        </div>
      </Header.LeftItem>
      <Header.RightItem>
        <PageSyncingBadge syncStatus={page.isSyncingWithServer} />
        <PageHeaderActions page={page} storeType={storeType} />
      </Header.RightItem>
    </Header>
  );
});

/** Doc editor page shared by /projects/:projectId/pages/:pageId and /docs/pages/:pageId. */
export const DocDetailView = observer(function DocDetailView({
  workspaceSlug,
  projectId = "",
  pageId,
}: {
  workspaceSlug: string;
  projectId?: string;
  pageId: string;
}) {
  const router = useAppRouter();
  const { createPage, fetchPageDetails } = usePageStore(storeType);
  const page = usePage({ pageId, storeType });
  const { getWorkspaceBySlug } = useWorkspace();
  const { uploadEditorAsset, duplicateEditorAsset } = useEditorAsset();
  const workspaceId = workspaceSlug ? (getWorkspaceBySlug(workspaceSlug)?.id ?? "") : "";
  const { canCurrentUserAccessPage, id, name, updateDescription } = page ?? {};

  const fetchEntityCallback = useCallback(
    async (payload: TSearchEntityRequestPayload) =>
      await workspaceService.searchEntity(workspaceSlug, {
        ...payload,
        ...(projectId ? { project_id: projectId } : {}),
      }),
    [projectId, workspaceSlug]
  );

  const { getEditorFileHandlers } = useEditorConfig();

  const { error: pageDetailsError } = useSWR(
    `PAGE_DETAILS_${projectId || "standalone"}_${pageId}`,
    () => fetchPageDetails(workspaceSlug, projectId, pageId),
    {
      revalidateIfStale: true,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    }
  );

  const pageRootHandlers: TPageRootHandlers = useMemo(
    () => ({
      create: createPage,
      fetchAllVersions: async (targetPageId) =>
        await projectPageVersionService.fetchAllVersions(workspaceSlug, projectId, targetPageId),
      fetchDescriptionBinary: async () => {
        if (!id) return;
        return await projectPageService.fetchDescriptionBinary(workspaceSlug, projectId, id);
      },
      fetchEntity: fetchEntityCallback,
      fetchVersionDetails: async (targetPageId, versionId) =>
        await projectPageVersionService.fetchVersionById(workspaceSlug, projectId, targetPageId, versionId),
      restoreVersion: async (targetPageId, versionId) =>
        await projectPageVersionService.restoreVersion(workspaceSlug, projectId, targetPageId, versionId),
      getRedirectionLink: (targetPageId) => {
        if (targetPageId) {
          return projectId
            ? `/${workspaceSlug}/projects/${projectId}/pages/${targetPageId}`
            : `/${workspaceSlug}/docs/pages/${targetPageId}`;
        }
        return projectId ? `/${workspaceSlug}/projects/${projectId}/pages` : `/${workspaceSlug}/docs`;
      },
      updateDescription: updateDescription ?? (async () => {}),
    }),
    [createPage, fetchEntityCallback, id, updateDescription, workspaceSlug, projectId]
  );

  const pageRootConfig: TPageRootConfig = useMemo(
    () => ({
      fileHandler: getEditorFileHandlers({
        projectId,
        uploadFile: async (blockId, file) => {
          const { asset_id } = await uploadEditorAsset({
            blockId,
            data: {
              entity_identifier: id ?? "",
              entity_type: EFileAssetType.PAGE_DESCRIPTION,
            },
            file,
            projectId,
            workspaceSlug,
          });
          return asset_id;
        },
        duplicateFile: async (assetId: string) => {
          const { asset_id } = await duplicateEditorAsset({
            assetId,
            entityId: id,
            entityType: EFileAssetType.PAGE_DESCRIPTION,
            projectId,
            workspaceSlug,
          });
          return asset_id;
        },
        workspaceId,
        workspaceSlug,
      }),
    }),
    [getEditorFileHandlers, projectId, workspaceId, workspaceSlug, uploadEditorAsset, id, duplicateEditorAsset]
  );

  const webhookConnectionParams: TWebhookConnectionQueryParams = useMemo(
    () => ({
      documentType: "project_page",
      projectId: projectId || "workspace",
      workspaceSlug,
    }),
    [projectId, workspaceSlug]
  );

  useEffect(() => {
    if (page?.deleted_at && page?.id) {
      router.push(pageRootHandlers.getRedirectionLink());
    }
  }, [page?.deleted_at, page?.id, router, pageRootHandlers]);

  if ((!page || !id) && !pageDetailsError) {
    return (
      <div className="grid size-full place-items-center">
        <LogoSpinner />
      </div>
    );
  }

  if (pageDetailsError || !canCurrentUserAccessPage) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center">
        <h3 className="text-center text-16 font-semibold">Page not found</h3>
        <p className="mt-3 text-center text-13 text-secondary">
          The page you are trying to access doesn{"'"}t exist or you don{"'"}t have permission to view it.
        </p>
        <Link
          href={projectId ? `/${workspaceSlug}/projects/${projectId}/pages` : `/${workspaceSlug}/docs`}
          className={cn(getButtonStyling("secondary", "base"), "mt-5")}
        >
          View other Pages
        </Link>
      </div>
    );
  }

  if (!page) return null;

  return (
    <>
      <PageHead title={name} />
      {/* The one page people may select and copy from: see "select-text" in styles/globals.css. */}
      <div className="flex h-full flex-col justify-between select-text">
        <div className="relative flex h-full w-full flex-shrink-0 flex-col overflow-hidden">
          <PageRoot
            config={pageRootConfig}
            handlers={pageRootHandlers}
            storeType={storeType}
            page={page}
            webhookConnectionParams={webhookConnectionParams}
            workspaceSlug={workspaceSlug}
            projectId={projectId || undefined}
          />
          <IssuePeekOverview />
        </div>
      </div>
    </>
  );
});
