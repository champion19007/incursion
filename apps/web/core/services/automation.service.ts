// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { API_BASE_URL } from "@incursion/constants";
import { APIService } from "@/services/api.service";

export type TAutomationRule = {
  id: string;
  project_id: string;
  name: string;
  enabled: boolean;
  trigger: Record<string, unknown>;
  conditions: Array<Record<string, unknown>>;
  actions: Array<Record<string, unknown>>;
  created_at: string;
  updated_at: string;
  created_by: string;
};

export type TAutomationRun = {
  id: string;
  rule_id: string;
  project_id: string;
  work_item_id: string | null;
  trigger_event: string;
  actions_taken: string;
  status: "success" | "failed" | "skipped";
  created_at: number;
};

class AutomationService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  private path(slug: string, projectId: string) {
    return `/api/workspaces/${slug}/projects/${projectId}/`;
  }

  async listRules(slug: string, projectId: string): Promise<TAutomationRule[]> {
    return (await this.get(`${this.path(slug, projectId)}automation-rules`)).data;
  }

  async createRule(slug: string, projectId: string, data: Partial<TAutomationRule>): Promise<TAutomationRule> {
    return (await this.post(`${this.path(slug, projectId)}automation-rules`, data)).data;
  }

  async updateRule(
    slug: string,
    projectId: string,
    ruleId: string,
    data: Partial<TAutomationRule>
  ): Promise<TAutomationRule> {
    return (await this.patch(`${this.path(slug, projectId)}automation-rules/${ruleId}`, data)).data;
  }

  async deleteRule(slug: string, projectId: string, ruleId: string): Promise<void> {
    await this.delete(`${this.path(slug, projectId)}automation-rules/${ruleId}`);
  }

  async listRuns(slug: string, projectId: string): Promise<TAutomationRun[]> {
    return (await this.get(`${this.path(slug, projectId)}automation-runs`)).data;
  }
}

export const automationService = new AutomationService();
