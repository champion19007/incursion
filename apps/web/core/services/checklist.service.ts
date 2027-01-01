/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@incursion/constants";
import { APIService } from "@/services/api.service";

export type TChecklistItem = {
  id: string;
  text: string;
  done: boolean;
  sort_order: number;
  created_by: string;
  created_at: string;
};

export type TChecklistChange = Partial<Pick<TChecklistItem, "text" | "done" | "sort_order">>;

/** A work item's checklist (edge backend only: apps/web/core/edge/checklist-routes.ts). */
class ChecklistService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }
  private path(slug: string, projectId: string, issueId: string) {
    return `/api/workspaces/${slug}/projects/${projectId}/issues/${issueId}/checklist-items/`;
  }
  async list(slug: string, projectId: string, issueId: string): Promise<TChecklistItem[]> {
    return (await this.get(this.path(slug, projectId, issueId))).data;
  }
  async create(slug: string, projectId: string, issueId: string, text: string): Promise<TChecklistItem> {
    return (await this.post(this.path(slug, projectId, issueId), { text })).data;
  }
  async update(
    slug: string,
    projectId: string,
    issueId: string,
    id: string,
    change: TChecklistChange
  ): Promise<TChecklistItem> {
    return (await this.patch(`${this.path(slug, projectId, issueId)}${id}/`, change)).data;
  }
  async remove(slug: string, projectId: string, issueId: string, id: string): Promise<void> {
    await this.delete(`${this.path(slug, projectId, issueId)}${id}/`);
  }
}

export const checklistService = new ChecklistService();
