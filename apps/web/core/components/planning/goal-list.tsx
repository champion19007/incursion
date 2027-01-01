import { useTranslation } from "@incursion/i18n";
import { CustomMenu } from "@incursion/ui";
import { cn, renderFormattedDate } from "@incursion/utils";
import { ProgressBar } from "@/components/agile/primitives";
import type { ProjectGoal } from "@/services/planning.service";
import { daysUntil, goalHealth } from "./goal-health";
import type { TGoalHealth } from "./goal-health";
import { GoalMetrics } from "./goal-metrics";
import { WorkItemLink } from "./work-item-link";

const HEALTH_STYLE: Record<TGoalHealth, string> = {
  achieved: "bg-success-subtle text-success-primary",
  on_track: "bg-success-subtle text-success-primary",
  at_risk: "bg-warning-subtle text-warning-primary",
  overdue: "bg-danger-subtle text-danger-primary",
  no_date: "bg-layer-2 text-secondary",
  archived: "bg-layer-2 text-secondary",
};

type Props = {
  workspaceSlug: string;
  projectId: string;
  goals: ProjectGoal[];
  onEdit: (goal: ProjectGoal) => void;
  onDelete: (goal: ProjectGoal) => void;
};

/** One card per goal: how it is going, the work that gets it done and the numbers it should move. */
export function GoalList({ workspaceSlug, projectId, goals, onEdit, onDelete }: Props) {
  const { t } = useTranslation();
  // oxlint-disable-next-line react/purity -- today's date decides what is late
  const today = new Date();
  const due = (goal: ProjectGoal) => {
    if (!goal.target_date) return "";
    const date = renderFormattedDate(goal.target_date) ?? goal.target_date;
    if (goal.status === "achieved" || goal.status === "archived") return t("agile.planning.target_on", { date });
    const left = daysUntil(goal.target_date, today);
    if (left === 0) return t("agile.planning.due_today");
    return left > 0
      ? t("agile.planning.due_in", { date, count: left })
      : t("agile.planning.due_past", { date, count: -left });
  };

  return (
    <ul aria-label={t("agile.planning.project_goals")} className="flex flex-col gap-3">
      {goals.map((goal) => {
        const health = goalHealth(goal, today);
        const done = goal.work_items.filter((item) => item.completed).length;
        return (
          <li key={goal.id} className="rounded-lg border border-subtle">
            <div className="flex items-start gap-3 px-4 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="min-w-0 text-14 font-semibold break-words text-primary">{goal.title}</h2>
                  <span className={cn("rounded-md px-1.5 py-0.5 text-12 font-medium", HEALTH_STYLE[health])}>
                    {t(`agile.planning.health.${health}`)}
                  </span>
                </div>
                <p className="text-12 text-secondary">
                  {[t(`agile.planning.goal_status.${goal.status}`), due(goal)].filter(Boolean).join(" · ")}
                </p>
                {goal.description && (
                  <p className="mt-1 max-w-3xl text-13 break-words whitespace-pre-wrap text-secondary">
                    {goal.description}
                  </p>
                )}
              </div>
              {goal.can_edit && (
                <CustomMenu
                  ellipsis
                  closeOnSelect
                  placement="bottom-end"
                  ariaLabel={t("agile.planning.actions_for", { title: goal.title })}
                >
                  <CustomMenu.MenuItem onClick={() => onEdit(goal)}>{t("agile.planning.edit")}</CustomMenu.MenuItem>
                  <CustomMenu.MenuItem onClick={() => onDelete(goal)}>{t("agile.planning.delete")}</CustomMenu.MenuItem>
                </CustomMenu>
              )}
            </div>
            <div className="grid border-t border-subtle max-lg:divide-y max-lg:divide-subtle lg:grid-cols-2 lg:divide-x lg:divide-subtle">
              <section aria-label={t("agile.planning.linked_items")} className="flex min-w-0 flex-col gap-2 px-4 py-3">
                <h3 className="flex items-center justify-between gap-2 text-13 font-medium text-primary">
                  {t("agile.planning.linked_items")}
                  {goal.work_items.length > 0 && (
                    <span className="font-normal text-12 text-secondary tabular-nums">
                      {t("agile.planning.done_of", { done, total: goal.work_items.length })}
                    </span>
                  )}
                </h3>
                {goal.work_items.length === 0 ? (
                  <p className="text-13 text-tertiary">{t("agile.planning.no_linked_items")}</p>
                ) : (
                  <>
                    <ProgressBar
                      label={t("agile.planning.goal_progress", { title: goal.title })}
                      percent={(done / goal.work_items.length) * 100}
                    />
                    <ul className="flex max-h-48 flex-col gap-1.5 overflow-y-auto pt-1">
                      {goal.work_items.map((item) => (
                        <li key={item.id}>
                          <WorkItemLink item={item} workspaceSlug={workspaceSlug} />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
              <GoalMetrics
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                goalId={goal.id}
                canEdit={goal.can_edit && goal.status !== "archived"}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
