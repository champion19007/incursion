/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@incursion/constants";
import type { ISection } from "@incursion/types";
// services
import { APIService } from "@/services/api.service";

export class SectionService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async getProjectSections(workspaceSlug: string, projectId: string): Promise<ISection[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/projects/${projectId}/sections/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async createSection(workspaceSlug: string, projectId: string, data: Partial<ISection>): Promise<ISection> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/sections/`, data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async patchSection(
    workspaceSlug: string,
    projectId: string,
    sectionId: string,
    data: Partial<ISection>
  ): Promise<ISection> {
    return this.patch(`/api/workspaces/${workspaceSlug}/projects/${projectId}/sections/${sectionId}/`, data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async deleteSection(workspaceSlug: string, projectId: string, sectionId: string): Promise<void> {
    return this.delete(`/api/workspaces/${workspaceSlug}/projects/${projectId}/sections/${sectionId}/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }
}
