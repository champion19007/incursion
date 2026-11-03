/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

export type TTimeEntry = {
  id: string;
  project_id: string;
  issue_id: string;
  issue_name: string;
  sequence_id: number;
  project_identifier: string;
  user_id: string;
  user_name: string;
  spent_on: string;
  duration_minutes: number;
  note: string;
};

export type TTimeEntryInput = Pick<TTimeEntry, "issue_id" | "spent_on" | "duration_minutes" | "note">;

export type TTimesheet = {
  results: TTimeEntry[];
  total_minutes: number;
  daily_totals: Record<string, number>;
  week_start: string;
  week_end: string;
  scope: "mine" | "project";
  can_view_project: boolean;
};

export class TimeTrackingService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  private path(workspaceSlug: string, projectId: string) {
    return `/api/workspaces/${workspaceSlug}/projects/${projectId}/time-entries/`;
  }

  async list(
    workspaceSlug: string,
    projectId: string,
    params: { week_start?: string; issue_id?: string; scope?: string } = {}
  ): Promise<TTimesheet> {
    const response = await this.get(this.path(workspaceSlug, projectId), {
      params: { ...params, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
    return response.data;
  }

  async create(workspaceSlug: string, projectId: string, data: TTimeEntryInput): Promise<TTimeEntry> {
    const response = await this.post(this.path(workspaceSlug, projectId), data, {
      params: { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
    return response.data;
  }

  async update(workspaceSlug: string, projectId: string, id: string, data: TTimeEntryInput): Promise<TTimeEntry> {
    const response = await this.patch(`${this.path(workspaceSlug, projectId)}${id}/`, data, {
      params: { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
    return response.data;
  }

  async remove(workspaceSlug: string, projectId: string, id: string): Promise<void> {
    await this.delete(`${this.path(workspaceSlug, projectId)}${id}/`);
  }
}

export const timeTrackingService = new TimeTrackingService();
