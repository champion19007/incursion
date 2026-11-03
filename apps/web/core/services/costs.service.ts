import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";
import type { PlanningPage } from "./planning.service";

export type ProjectBudget = { id: string; currency: string; planned_amount: string };
export type CostRate = {
  id: string;
  member_id: string;
  member_name: string;
  hourly_rate: string;
  effective_from: string;
};
export type ProjectExpense = { id: string; spent_on: string; amount: string; category: string; description: string };
export type CostRange = { start_date?: string; end_date?: string };
export type CostReport = {
  budget: ProjectBudget | null;
  contributors: { id: string; name: string }[];
  summary: null | {
    labor_cost: string;
    expense_cost: string;
    known_cost: string;
    remaining: string;
    minutes: number;
    unpriced_minutes: number;
    start_date: string | null;
    end_date: string | null;
  };
};

class CostsService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }
  private path(slug: string, projectId: string) {
    return `/api/workspaces/${slug}/projects/${projectId}/`;
  }
  async report(slug: string, projectId: string, range: CostRange): Promise<CostReport> {
    return (await this.get(`${this.path(slug, projectId)}budget/`, { params: range })).data;
  }
  async budget(
    slug: string,
    projectId: string,
    data: Pick<ProjectBudget, "currency" | "planned_amount">
  ): Promise<ProjectBudget> {
    return (await this.post(`${this.path(slug, projectId)}budget/`, data)).data;
  }
  async rates(slug: string, projectId: string, page: number): Promise<PlanningPage<CostRate>> {
    return (await this.get(`${this.path(slug, projectId)}cost-rates/`, { params: { page } })).data;
  }
  async addRate(slug: string, projectId: string, data: Omit<CostRate, "id" | "member_name">): Promise<CostRate> {
    return (await this.post(`${this.path(slug, projectId)}cost-rates/`, data)).data;
  }
  async removeRate(slug: string, projectId: string, id: string): Promise<void> {
    await this.delete(`${this.path(slug, projectId)}cost-rates/${id}/`);
  }
  async expenses(
    slug: string,
    projectId: string,
    page: number,
    range: CostRange
  ): Promise<PlanningPage<ProjectExpense>> {
    return (await this.get(`${this.path(slug, projectId)}expenses/`, { params: { page, ...range } })).data;
  }
  async saveExpense(
    slug: string,
    projectId: string,
    data: Omit<ProjectExpense, "id">,
    id?: string
  ): Promise<ProjectExpense> {
    const path = `${this.path(slug, projectId)}expenses/`;
    const config = { params: { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone } };
    return (id ? await this.patch(`${path}${id}/`, data, config) : await this.post(path, data, config)).data;
  }
  async removeExpense(slug: string, projectId: string, id: string): Promise<void> {
    await this.delete(`${this.path(slug, projectId)}expenses/${id}/`);
  }
}

export const costsService = new CostsService();
