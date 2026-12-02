/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type { AI_EDITOR_TASKS } from "@plane/constants";
import type {
  TAiAgentPayload,
  TAiAgentResponse,
  TAiAutoTriageResult,
  TAiCycleWrapUpResult,
  TAiDraftWorkItem,
  TAiNlFilterResult,
  TAiSplitCreatedItem,
  TAiSplitTask,
  TAiStatusResult,
  TAiWeeklyRecapResult,
} from "@/edge/session";
import { APIService } from "@/services/api.service";
// FIXME:
// import { IGptResponse } from "@plane/types";

export type TTaskPayload = {
  casual_score?: number;
  formal_score?: number;
  task: AI_EDITOR_TASKS;
  text_input: string;
};

export class AIService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async createGptTask(workspaceSlug: string, data: { prompt: string; task: string }): Promise<any> {
    return this.post(`/api/workspaces/${workspaceSlug}/ai-assistant/`, data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response;
      });
  }

  async performEditorTask(
    workspaceSlug: string,
    data: TTaskPayload
  ): Promise<{
    response: string;
  }> {
    return this.post(`/api/workspaces/${workspaceSlug}/rephrase-grammar/`, data)
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async draftWorkItem(workspaceSlug: string, projectId: string, prompt: string): Promise<{ draft: TAiDraftWorkItem }> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/ai/draft-work-item`, { prompt })
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }

  async autoTriageIntake(workspaceSlug: string, projectId: string, workItemId: string): Promise<TAiAutoTriageResult> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/intake/${workItemId}/auto-triage`, {})
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }

  async parseAiFilter(workspaceSlug: string, projectId: string, query: string): Promise<TAiNlFilterResult> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/ai/parse-filter`, { query })
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }

  async splitWorkItem(
    workspaceSlug: string,
    projectId: string,
    itemId: string,
    input: { instruction?: string; apply?: boolean; tasks?: TAiSplitTask[] }
  ): Promise<{ tasks?: TAiSplitTask[]; created?: { items: TAiSplitCreatedItem[] } }> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/work-items/${itemId}/ai/split`, input)
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }

  async weeklyRecap(workspaceSlug: string, projectId: string): Promise<TAiWeeklyRecapResult> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/ai/weekly-recap`, {})
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }

  async cycleWrapUp(workspaceSlug: string, projectId: string, cycleId: string): Promise<TAiCycleWrapUpResult> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/cycles/${cycleId}/ai/wrap-up`, {})
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }

  async getStatus(workspaceSlug: string): Promise<TAiStatusResult> {
    return this.get(`/api/workspaces/${workspaceSlug}/ai/status`)
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }

  async runAgent(workspaceSlug: string, payload: TAiAgentPayload): Promise<TAiAgentResponse> {
    return this.post(`/api/workspaces/${workspaceSlug}/ai/agent`, payload)
      .then((res) => res?.data)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }
}
