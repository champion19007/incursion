/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { set, sortBy } from "lodash-es";
import { action, computed, makeObservable, observable, runInAction } from "mobx";
import { computedFn } from "mobx-utils";
// types
import type { ISection } from "@plane/types";
// services
import { SectionService } from "@/services/section.service";
// store
import type { CoreRootStore } from "./root.store";

export interface ISectionStore {
  // observables
  sectionMap: Record<string, ISection>;
  fetchedMap: Record<string, boolean>;
  // computed
  projectSections: ISection[] | undefined;
  // computed actions
  getProjectSections: (projectId: string | undefined | null) => ISection[] | undefined;
  getSectionById: (sectionId: string) => ISection | null;
  // fetch actions
  fetchProjectSections: (workspaceSlug: string, projectId: string) => Promise<ISection[]>;
  // crud actions
  createSection: (workspaceSlug: string, projectId: string, data: Partial<ISection>) => Promise<ISection>;
  updateSection: (
    workspaceSlug: string,
    projectId: string,
    sectionId: string,
    data: Partial<ISection>
  ) => Promise<ISection>;
  deleteSection: (workspaceSlug: string, projectId: string, sectionId: string) => Promise<void>;
}

export class SectionStore implements ISectionStore {
  // observables
  sectionMap: Record<string, ISection> = {};
  fetchedMap: Record<string, boolean> = {};
  // root store
  rootStore;
  // services
  sectionService;

  constructor(_rootStore: CoreRootStore) {
    makeObservable(this, {
      sectionMap: observable,
      fetchedMap: observable,
      // computed
      projectSections: computed,
      // actions
      fetchProjectSections: action,
      createSection: action,
      updateSection: action,
      deleteSection: action,
    });

    this.rootStore = _rootStore;
    this.sectionService = new SectionService();
  }

  /**
   * Sections belonging to the current project, ordered by sort_order.
   */
  get projectSections() {
    const projectId = this.rootStore.router.projectId;
    if (!projectId || !this.fetchedMap[projectId]) return;
    return sortBy(
      Object.values(this.sectionMap).filter((section) => section?.project_id === projectId),
      "sort_order"
    );
  }

  getProjectSections = computedFn((projectId: string | undefined | null) => {
    if (!projectId || !this.fetchedMap[projectId]) return;
    return sortBy(
      Object.values(this.sectionMap).filter((section) => section?.project_id === projectId),
      "sort_order"
    );
  });

  getSectionById = computedFn((sectionId: string): ISection | null => this.sectionMap?.[sectionId] || null);

  fetchProjectSections = async (workspaceSlug: string, projectId: string) =>
    await this.sectionService.getProjectSections(workspaceSlug, projectId).then((response) => {
      runInAction(() => {
        response.forEach((section) => {
          set(this.sectionMap, [section.id], section);
        });
        set(this.fetchedMap, projectId, true);
      });
      return response;
    });

  createSection = async (workspaceSlug: string, projectId: string, data: Partial<ISection>) =>
    await this.sectionService.createSection(workspaceSlug, projectId, data).then((response) => {
      runInAction(() => {
        set(this.sectionMap, [response.id], response);
      });
      return response;
    });

  updateSection = async (workspaceSlug: string, projectId: string, sectionId: string, data: Partial<ISection>) => {
    const originalSection = this.sectionMap[sectionId];
    try {
      // optimistic update, rolled back below if the request fails
      runInAction(() => {
        set(this.sectionMap, [sectionId], { ...originalSection, ...data });
      });
      return await this.sectionService.patchSection(workspaceSlug, projectId, sectionId, data);
    } catch (error) {
      runInAction(() => {
        set(this.sectionMap, [sectionId], originalSection);
      });
      throw error;
    }
  };

  deleteSection = async (workspaceSlug: string, projectId: string, sectionId: string) => {
    if (!this.sectionMap[sectionId]) return;
    await this.sectionService.deleteSection(workspaceSlug, projectId, sectionId);
    runInAction(() => {
      delete this.sectionMap[sectionId];
    });
  };
}
