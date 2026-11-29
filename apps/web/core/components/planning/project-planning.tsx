import { Target } from "lucide-react";
import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { Link } from "react-router";
import useSWR from "swr";
import type { PlanningWorkItem, ProjectGoal, ProjectIdea } from "@/services/planning.service";
import { planningService } from "@/services/planning.service";
import { GoalEditor } from "./goal-editor";
import { GoalMetrics } from "./goal-metrics";
import { IdeaEditor } from "./idea-editor";
import { FeatureDialog } from "./feature-dialog";
import { ideaStatuses, planningButton, planningPrimaryButton, planningTab, planningError } from "./styles";

type Props = { workspaceSlug: string; projectId: string };

function WorkItemLink({ item, workspaceSlug }: { item: PlanningWorkItem; workspaceSlug: string }) {
  return (
    <Link
      to={`/${workspaceSlug}/browse/${item.identifier}/`}
      className="text-13 text-accent-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {item.identifier} · {item.name}
    </Link>
  );
}

export function ProjectPlanning({ workspaceSlug, projectId }: Props) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"goals" | "ideas">("goals");
  const [goalPage, setGoalPage] = useState(1);
  const [ideaPage, setIdeaPage] = useState(1);
  const [editor, setEditor] = useState<"goal" | "idea" | null>(null);
  const [goal, setGoal] = useState<ProjectGoal | undefined>();
  const [idea, setIdea] = useState<ProjectIdea | undefined>();
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [converting, setConverting] = useState<string | null>(null);
  const goals = useSWR(["project-goals", workspaceSlug, projectId, goalPage], () =>
    planningService.goals(workspaceSlug, projectId, { page: goalPage })
  );
  const ideas = useSWR(["project-ideas", workspaceSlug, projectId, ideaPage], () =>
    planningService.ideas(workspaceSlug, projectId, ideaPage)
  );
  const active = tab === "goals" ? goals : ideas;
  const page = tab === "goals" ? goalPage : ideaPage;

  function openEditor(kind: "goal" | "idea", item?: ProjectGoal | ProjectIdea) {
    setEditor(kind);
    setGoal(kind === "goal" ? (item as ProjectGoal | undefined) : undefined);
    setIdea(kind === "idea" ? (item as ProjectIdea | undefined) : undefined);
    setActionError(null);
    setNotice("");
  }

  function saved(kind: "goal" | "idea") {
    setEditor(null);
    setNotice(kind === "goal" ? t("agile.planning.goal_saved") : t("agile.planning.idea_saved"));
    void goals.mutate();
    void ideas.mutate();
  }

  async function convert(item: ProjectIdea) {
    setConverting(item.id);
    setActionError(null);
    try {
      const result = await planningService.convert(workspaceSlug, projectId, item.id);
      setNotice(t("agile.planning.idea_converted", { identifier: result.work_item?.identifier ?? "" }));
      void ideas.mutate();
      void goals.mutate();
    } catch (cause) {
      setActionError(planningError(cause));
    } finally {
      setConverting(null);
    }
  }

  return (
    <section
      aria-label={t("agile.planning.page_label")}
      className="h-full min-w-0 overflow-y-auto px-4 pt-4 pb-8 md:px-[26px]"
    >
      <div className="w-full space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-18 font-bold text-primary">{t("agile.planning.heading")}</h1>
            <p className="mt-1 text-13 text-secondary">{t("agile.planning.intro")}</p>
          </div>
          {!editor && (
            <button
              type="button"
              className={planningPrimaryButton}
              onClick={() => openEditor(tab === "goals" ? "goal" : "idea")}
            >
              {tab === "goals" ? t("agile.planning.new_goal") : t("agile.planning.new_idea")}
            </button>
          )}
        </header>
        <nav aria-label={t("agile.planning.views")} className="flex gap-6 border-b border-subtle">
          {(["goals", "ideas"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              disabled={!!editor}
              className={planningTab}
              onClick={() => {
                setTab(value);
                setActionError(null);
                setNotice("");
              }}
            >
              {value === "goals" ? t("agile.planning.goals") : t("agile.planning.idea_board")}
            </button>
          ))}
        </nav>
        {notice && (
          <p role="status" className="text-13 text-primary">
            {notice}
          </p>
        )}
        {actionError && (
          <p role="alert" className="text-13 text-primary">
            {actionError}
          </p>
        )}
        {editor === "goal" && (
          <FeatureDialog
            title={goal ? t("agile.planning.edit_goal") : t("agile.planning.new_goal")}
            onClose={() => setEditor(null)}
          >
            <GoalEditor
              key={goal?.id ?? "new-goal"}
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              initial={goal}
              onCancel={() => setEditor(null)}
              onSaved={() => saved("goal")}
            />
          </FeatureDialog>
        )}
        {editor === "idea" && (
          <FeatureDialog
            title={idea ? t("agile.planning.edit_idea") : t("agile.planning.new_idea")}
            onClose={() => setEditor(null)}
          >
            <IdeaEditor
              key={idea?.id ?? "new-idea"}
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              initial={idea}
              onCancel={() => setEditor(null)}
              onSaved={() => saved("idea")}
            />
          </FeatureDialog>
        )}
        {active.isLoading && (
          <p role="status" className="text-13 text-secondary">
            Loading {tab === "goals" ? "goals" : "ideas"}…
          </p>
        )}
        {active.error ? (
          <div role="alert" className="space-y-2 text-13 text-primary">
            <p>
              {tab === "goals" ? t("agile.planning.project_goals_failed") : t("agile.planning.project_ideas_failed")}
            </p>
            <button type="button" className={planningButton} onClick={() => void active.mutate()}>
              {t("agile.planning.retry")}
            </button>
          </div>
        ) : (
          <>
            {tab === "goals" && goals.data && (
              <section aria-label={t("agile.planning.project_goals")} className="space-y-4">
                {goals.data.count === 0 && (
                  <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-subtle px-6 py-10 text-center">
                    <span className="grid size-10 place-items-center rounded-lg bg-layer-2 text-secondary">
                      <Target className="size-5" />
                    </span>
                    <div>
                      <h2 className="text-14 font-bold text-primary">{t("agile.planning.no_goals_title")}</h2>
                      <p className="mt-1 max-w-md text-13 text-secondary">{t("agile.planning.no_goals_body")}</p>
                    </div>
                    {!editor && (
                      <button type="button" className={planningPrimaryButton} onClick={() => openEditor("goal")}>
                        {t("agile.planning.new_goal")}
                      </button>
                    )}
                  </div>
                )}
                {goals.data.results.map((item) => {
                  const completed = item.work_items.filter((work) => work.completed).length;
                  return (
                    <article
                      key={item.id}
                      className="min-w-0 space-y-3 rounded border border-strong bg-surface-1 p-4"
                      aria-label={item.title}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <h2 className="font-semibold break-words text-primary">{item.title}</h2>
                          <p className="text-13 text-secondary">
                            {t(`agile.planning.goal_status.${item.status}`)}
                            {item.target_date ? ` · Target ${item.target_date}` : " · No target date"}
                          </p>
                        </div>
                        {item.can_edit && (
                          <button
                            type="button"
                            disabled={!!editor}
                            className={planningButton}
                            aria-label={t("agile.planning.edit_goal_named", { title: item.title })}
                            onClick={() => openEditor("goal", item)}
                          >
                            {t("agile.planning.edit")}
                          </button>
                        )}
                      </div>
                      {item.description && (
                        <p className="text-13 break-words whitespace-pre-wrap text-primary">{item.description}</p>
                      )}
                      <div className="space-y-2">
                        <p className="text-13 font-medium text-primary">
                          {completed} of {item.work_items.length} linked work items completed
                        </p>
                        {item.work_items.length > 0 && (
                          <progress
                            aria-label={t("agile.planning.goal_progress", { title: item.title })}
                            value={completed}
                            max={item.work_items.length}
                            className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-layer-2 [&::-moz-progress-bar]:bg-accent-primary [&::-webkit-progress-bar]:bg-layer-2 [&::-webkit-progress-value]:bg-accent-primary"
                          />
                        )}
                        <ul className="space-y-2">
                          {item.work_items.map((work) => (
                            <li key={work.id} className="break-words">
                              <WorkItemLink item={work} workspaceSlug={workspaceSlug} />
                              {work.completed && (
                                <span className="ml-2 text-13 text-secondary">{t("agile.planning.completed")}</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <GoalMetrics
                        workspaceSlug={workspaceSlug}
                        projectId={projectId}
                        goalId={item.id}
                        canEdit={item.can_edit && item.status !== "archived"}
                      />
                    </article>
                  );
                })}
              </section>
            )}
            {tab === "ideas" && ideas.data && (
              <>
                {ideas.data.count === 0 && <p className="text-13 text-secondary">{t("agile.planning.no_ideas")}</p>}
                <section
                  aria-label={t("agile.planning.idea_board")}
                  className="flex items-start gap-4 overflow-x-auto pb-4"
                >
                  {Object.keys(ideaStatuses).map((value) => {
                    const label = t(`agile.planning.idea_status.${value}`);
                    const items = (ideas.data?.results ?? []).filter((item) => item.status === value);
                    return (
                      <section
                        key={value}
                        className="w-72 shrink-0 rounded-md bg-layer-1 p-3"
                        aria-label={t("agile.planning.status_ideas", { status: label })}
                      >
                        <h2 className="mb-3 text-13 font-semibold text-primary">
                          {t("agile.planning.status_count", { status: label, count: items.length })}
                        </h2>
                        {items.length === 0 && (
                          <p className="text-13 text-secondary">
                            {t("agile.planning.status_empty", { status: label })}
                          </p>
                        )}
                        <div className="space-y-3">
                          {items.map((item) => (
                            <article
                              key={item.id}
                              aria-label={item.title}
                              className="min-w-0 space-y-3 rounded border border-strong bg-surface-1 p-3"
                            >
                              <h3 className="text-13 font-semibold break-words text-primary">{item.title}</h3>
                              {item.description && (
                                <p className="text-13 break-words whitespace-pre-wrap text-primary">
                                  {item.description}
                                </p>
                              )}
                              {item.goal_id && (
                                <p className="text-13 text-secondary">{t("agile.planning.linked_to_goal")}</p>
                              )}
                              {item.work_item && <WorkItemLink item={item.work_item} workspaceSlug={workspaceSlug} />}
                              {item.can_edit && (
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    disabled={!!editor || converting === item.id}
                                    className={planningButton}
                                    aria-label={t("agile.planning.edit_idea_named", { title: item.title })}
                                    onClick={() => openEditor("idea", item)}
                                  >
                                    {t("agile.planning.edit")}
                                  </button>
                                  {!item.work_item && item.status !== "archived" && (
                                    <button
                                      type="button"
                                      disabled={!!editor || !!converting}
                                      className={planningButton}
                                      onClick={() => void convert(item)}
                                    >
                                      {converting === item.id
                                        ? t("agile.workbench.creating")
                                        : t("agile.boards.create_work_item")}
                                    </button>
                                  )}
                                </div>
                              )}
                            </article>
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </section>
              </>
            )}
            {active.data && (page > 1 || active.data.next_page) && (
              <footer className="flex flex-wrap items-center justify-between gap-3 text-13 text-secondary">
                <p>
                  Page {page} · {active.data.count} {tab} total
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || !!editor}
                    className={planningButton}
                    onClick={() => (tab === "goals" ? setGoalPage(page - 1) : setIdeaPage(page - 1))}
                  >
                    {t("agile.planning.previous_page")}
                  </button>
                  <button
                    type="button"
                    disabled={!active.data.next_page || !!editor}
                    className={planningButton}
                    onClick={() => (tab === "goals" ? setGoalPage(page + 1) : setIdeaPage(page + 1))}
                  >
                    {t("agile.planning.next_page")}
                  </button>
                </div>
              </footer>
            )}
          </>
        )}
      </div>
    </section>
  );
}
