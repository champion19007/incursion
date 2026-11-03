import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";
import type { PlanningPage } from "./planning.service";

export type PortfolioProject = {
  id: string;
  name: string;
  identifier: string;
  work_items: number;
  completed_items: number;
  overdue_items: number;
  goal_count: number;
  achieved_goals: number;
  open_risks: number;
  time_minutes: number;
  time_scope: "project" | "mine";
};
export type PortfolioMember = {
  member_id: string;
  member_name: string;
  open_items: number;
  overdue_items: number;
  project_count: number;
};
export type PortfolioPage<T> = PlanningPage<T> & { today: string };

class PortfolioService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }
  async projects(slug: string, page: number, search: string): Promise<PortfolioPage<PortfolioProject>> {
    return (
      await this.get(`/api/workspaces/${slug}/portfolio/`, {
        params: { view: "projects", page, search, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      })
    ).data;
  }
  async workload(slug: string, page: number, search: string): Promise<PortfolioPage<PortfolioMember>> {
    return (
      await this.get(`/api/workspaces/${slug}/portfolio/`, {
        params: { view: "workload", page, search, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
      })
    ).data;
  }
}
export const portfolioService = new PortfolioService();
