import { API_BASE_URL } from "@incursion/constants";
import { APIService } from "@/services/api.service";

export type PlanningWorkItem = { id: string; name: string; identifier: string; completed: boolean };
export type GoalStatus = "planned" | "active" | "achieved" | "archived";
export type IdeaStatus = "inbox" | "exploring" | "accepted" | "archived";
export type PlanningItem = {
  id: string;
  title: string;
  description: string;
  can_edit: boolean;
};
export type ProjectGoal = PlanningItem & {
  status: GoalStatus;
  target_date: string | null;
  work_items: PlanningWorkItem[];
};
export type ProjectIdea = PlanningItem & {
  status: IdeaStatus;
  goal_id: string | null;
  work_item: PlanningWorkItem | null;
};
export type GoalInput = Pick<ProjectGoal, "title" | "description" | "status" | "target_date"> & { issue_ids: string[] };
export type IdeaInput = Pick<ProjectIdea, "title" | "description" | "status" | "goal_id">;
export type GoalMetricInput = {
  name: string;
  unit: string;
  start_value: string;
  target_value: string;
  current_value: string;
};
export type GoalMetric = GoalMetricInput & { id: string; progress_percent: number; updated_at: string };
export type PlanningPage<T> = { results: T[]; count: number; next_page: number | null };

class PlanningService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  private path(slug: string, projectId: string) {
    return `/api/workspaces/${slug}/projects/${projectId}/`;
  }

  async goals(slug: string, projectId: string, page: number): Promise<PlanningPage<ProjectGoal>> {
    return (await this.get(`${this.path(slug, projectId)}goals/`, { params: { page } })).data;
  }

  /** Every goal to choose from. */
  // ponytail: the newest 200; add a search if a project ever has more goals.
  async allGoals(slug: string, projectId: string): Promise<ProjectGoal[]> {
    return (await this.get(`${this.path(slug, projectId)}goals/`, { params: { page_size: 200 } })).data.results;
  }

  async ideas(slug: string, projectId: string, page: number): Promise<PlanningPage<ProjectIdea>> {
    return (await this.get(`${this.path(slug, projectId)}ideas/`, { params: { page, page_size: 200 } })).data;
  }

  async workItems(slug: string, projectId: string, search: string): Promise<PlanningPage<PlanningWorkItem>> {
    return (await this.get(`${this.path(slug, projectId)}planning/work-items/`, { params: { search } })).data;
  }

  async saveGoal(slug: string, projectId: string, data: GoalInput, id?: string): Promise<ProjectGoal> {
    const path = `${this.path(slug, projectId)}goals/`;
    return (id ? await this.patch(`${path}${id}/`, data) : await this.post(path, data)).data;
  }

  async saveIdea(slug: string, projectId: string, data: IdeaInput, id?: string): Promise<ProjectIdea> {
    const path = `${this.path(slug, projectId)}ideas/`;
    return (id ? await this.patch(`${path}${id}/`, data) : await this.post(path, data)).data;
  }

  async remove(slug: string, projectId: string, kind: "goals" | "ideas", id: string): Promise<void> {
    await this.delete(`${this.path(slug, projectId)}${kind}/${id}/`);
  }

  async convert(slug: string, projectId: string, id: string): Promise<ProjectIdea> {
    return (await this.post(`${this.path(slug, projectId)}ideas/${id}/convert/`, {})).data;
  }

  async metrics(slug: string, projectId: string, goalId: string): Promise<GoalMetric[]> {
    return (await this.get(`${this.path(slug, projectId)}goals/${goalId}/metrics/`)).data;
  }

  async saveMetric(
    slug: string,
    projectId: string,
    goalId: string,
    data: GoalMetricInput,
    id?: string
  ): Promise<GoalMetric> {
    const path = `${this.path(slug, projectId)}goals/${goalId}/metrics/`;
    return (id ? await this.patch(`${path}${id}/`, data) : await this.post(path, data)).data;
  }

  async removeMetric(slug: string, projectId: string, goalId: string, id: string): Promise<void> {
    await this.delete(`${this.path(slug, projectId)}goals/${goalId}/metrics/${id}/`);
  }
}

export const planningService = new PlanningService();
