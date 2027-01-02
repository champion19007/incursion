/**
 * Copyright (c) 2026-present Incursion contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Background Screen Prefetcher:
// After sign-in and workspace authentication, loads the code of every page and
// pre-warms the stores of the first projects during idle time, so screens open without waiting.

import { useEffect } from "react";
import { useCycle } from "@/hooks/store/use-cycle";
import { useLabel } from "@/hooks/store/use-label";
import { useModule } from "@/hooks/store/use-module";
import { EPageStoreType, usePageStore } from "@/hooks/store/use-page-store";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { useProjectView } from "@/hooks/store/use-project-view";
import { cancelIdle, requestIdle } from "@/lib/idle-task";
import { preloadPages } from "@/lib/preload-pages";

const prefetchedProjects = new Set<string>();

const quietly = (promise: Promise<unknown> | undefined) => void promise?.catch(() => undefined);

/** Loads the projects' iterations, modules and views ahead of time, so opening them is instant. */
export const useBackgroundPrefetch = (workspaceSlug: string | undefined) => {
  const { workspaceProjectIds, getPartialProjectById, fetchStatus } = useProject();
  const { fetchAllCycles } = useCycle();
  const { fetchModules } = useModule();
  const { fetchViews } = useProjectView();
  const { fetchProjectStates } = useProjectState();
  const { fetchProjectLabels } = useLabel();
  const projectPageStore = usePageStore(EPageStoreType.PROJECT);

  // Once the workspace's data is here, so hundreds of page files never hold the first screen back.
  // The new work item form first: C opens it from any page.
  // Its own step: later changes to the project list must not cancel or repeat it.
  const isLoaded = !!fetchStatus;
  useEffect(() => {
    if (!isLoaded) return;
    const id = requestIdle(
      () => {
        quietly(import("@/components/issues/issue-modal/modal").then((modal) => modal.loadIssueModalForm()));
        void preloadPages();
      },
      { timeout: 2000 }
    );
    return () => cancelIdle(id);
  }, [isLoaded]);

  useEffect(() => {
    if (!workspaceSlug || !workspaceProjectIds || workspaceProjectIds.length === 0) return;

    // Pick up to 3 priority projects (first active projects in workspace)
    const priorityProjectIds = workspaceProjectIds.slice(0, 3);
    const unPrefetched = priorityProjectIds.filter((id) => !prefetchedProjects.has(`${workspaceSlug}:${id}`));
    if (unPrefetched.length === 0) return;

    // Use requestIdleCallback if available, fallback to setTimeout
    const scheduleIdle =
      typeof window !== "undefined" && "requestIdleCallback" in window
        ? (cb: () => void) =>
            (
              window as unknown as {
                requestIdleCallback: (fn: () => void, opts?: { timeout: number }) => number;
              }
            ).requestIdleCallback(cb, { timeout: 2000 })
        : (cb: () => void) => window.setTimeout(cb, 300);

    const cancelSchedule = scheduleIdle(() => {
      // Warm stores for un-prefetched priority projects sequentially in background
      for (const projectId of unPrefetched) {
        prefetchedProjects.add(`${workspaceSlug}:${projectId}`);
        const project = getPartialProjectById(projectId);

        quietly(fetchProjectStates(workspaceSlug, projectId));
        quietly(fetchProjectLabels(workspaceSlug, projectId));

        if (project?.cycle_view) {
          quietly(fetchAllCycles(workspaceSlug, projectId));
        }

        if (project?.module_view) {
          quietly(fetchModules(workspaceSlug, projectId));
        }

        if (project?.issue_views_view) {
          quietly(fetchViews(workspaceSlug, projectId));
        }

        if (project?.page_view) {
          quietly(projectPageStore.fetchPagesList(workspaceSlug, projectId));
        }

        // Not the work items: their store holds one project's list, the one on screen, and would
        // show another project's in its place.
      }
    });

    const timerId = typeof cancelSchedule === "number" ? cancelSchedule : undefined;
    return () => {
      if (timerId !== undefined) {
        if (typeof window !== "undefined" && "cancelIdleCallback" in window) {
          try {
            (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(timerId);
          } catch {
            clearTimeout(timerId);
          }
        } else {
          clearTimeout(timerId);
        }
      }
    };
  }, [
    workspaceSlug,
    workspaceProjectIds,
    getPartialProjectById,
    fetchAllCycles,
    fetchModules,
    fetchViews,
    fetchProjectStates,
    fetchProjectLabels,
    projectPageStore,
  ]);
};
