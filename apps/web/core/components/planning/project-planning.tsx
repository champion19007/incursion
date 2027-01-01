import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import {
  AgileDialog,
  AgileHeading,
  AgilePage,
  EmptyState,
  ListLoading,
  LoadFailed,
  PageTabs,
  Pager,
} from "@/components/agile/primitives";
import { askFirst } from "@/components/common/confirm";
import type { IdeaStatus, ProjectGoal, ProjectIdea } from "@/services/planning.service";
import { planningService } from "@/services/planning.service";
import { GoalEditor } from "./goal-editor";
import { GoalList } from "./goal-list";
import { IdeaBoard } from "./idea-board";
import { IdeaEditor } from "./idea-editor";
import { planningError } from "./styles";

type Props = { workspaceSlug: string; projectId: string };
type TKind = "goals" | "ideas";
/** The dialog that is open; without an item it makes a new one. */
type TEditing = { kind: "goals"; item?: ProjectGoal } | { kind: "ideas"; item?: ProjectIdea };

/** Project > Goals & ideas: what the project is for, and what it could do next. */
export function ProjectPlanning({ workspaceSlug, projectId }: Props) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<TKind>("goals");
  const [goalPage, setGoalPage] = useState(1);
  const [ideaPage, setIdeaPage] = useState(1);
  const [editing, setEditing] = useState<TEditing | null>(null);
  const [converting, setConverting] = useState<string | null>(null);
  const goals = useSWR(["project-goals", workspaceSlug, projectId, goalPage], () =>
    planningService.goals(workspaceSlug, projectId, goalPage)
  );
  const allGoals = useSWR(["all-project-goals", workspaceSlug, projectId], () =>
    planningService.allGoals(workspaceSlug, projectId)
  );
  const ideas = useSWR(["project-ideas", workspaceSlug, projectId, ideaPage], () =>
    planningService.ideas(workspaceSlug, projectId, ideaPage)
  );
  const active = tab === "goals" ? goals : ideas;
  const refresh = () => Promise.all([goals.mutate(), allGoals.mutate(), ideas.mutate()]);

  /** Makes a change, shows what came of it and reloads. */
  const run = async (work: () => Promise<string>) => {
    try {
      setToast({ type: TOAST_TYPE.SUCCESS, title: await work() });
    } catch (cause) {
      setToast({ type: TOAST_TYPE.ERROR, title: t("agile.planning.not_saved"), message: planningError(cause) });
    }
    await refresh();
  };

  const remove = async (kind: TKind, item: ProjectGoal | ProjectIdea) => {
    const isGoal = kind === "goals";
    const yes = await askFirst({
      title: t(isGoal ? "agile.planning.delete_goal" : "agile.planning.delete_idea"),
      content: t(isGoal ? "agile.planning.delete_goal_body" : "agile.planning.delete_idea_body", { title: item.title }),
      action: t("agile.planning.delete"),
    });
    if (!yes) return;
    await run(async () => {
      await planningService.remove(workspaceSlug, projectId, kind, item.id);
      return t(isGoal ? "agile.planning.goal_deleted" : "agile.planning.idea_deleted");
    });
  };

  const move = (idea: ProjectIdea, status: IdeaStatus) => {
    // The card moves at once; the reload in run() puts it back if the change is refused.
    void ideas.mutate(
      (data) =>
        data && { ...data, results: data.results.map((one) => (one.id === idea.id ? { ...one, status } : one)) },
      { revalidate: false }
    );
    void run(async () => {
      const { title, description, goal_id } = idea;
      await planningService.saveIdea(workspaceSlug, projectId, { title, description, goal_id, status }, idea.id);
      return t("agile.planning.idea_moved", { status: t(`agile.planning.idea_status.${status}`) });
    });
  };

  const convert = async (idea: ProjectIdea) => {
    setConverting(idea.id);
    await run(async () => {
      const result = await planningService.convert(workspaceSlug, projectId, idea.id);
      return t("agile.planning.idea_converted", { identifier: result.work_item?.identifier ?? "" });
    });
    setConverting(null);
  };

  const add = (
    <Button variant="primary" size="xl" onClick={() => setEditing({ kind: tab })}>
      {t(tab === "goals" ? "agile.planning.new_goal" : "agile.planning.new_idea")}
    </Button>
  );
  const dialogProps = {
    workspaceSlug,
    projectId,
    onCancel: () => setEditing(null),
    onSaved: async () => {
      await refresh();
      setEditing(null);
    },
  };

  return (
    <AgilePage>
      <AgileHeading title={t("agile.planning.heading")} description={t("agile.planning.intro")}>
        {!!active.data?.count && add}
      </AgileHeading>
      <PageTabs
        label={t("agile.planning.views")}
        tabs={[
          { key: "goals", label: t("agile.planning.goals"), count: goals.data?.count },
          { key: "ideas", label: t("agile.planning.ideas"), count: ideas.data?.count },
        ]}
        value={tab}
        onChange={setTab}
      />
      {active.isLoading && <ListLoading />}
      {active.error && !active.data && (
        <LoadFailed
          message={t(tab === "goals" ? "agile.planning.project_goals_failed" : "agile.planning.project_ideas_failed")}
          onRetry={() => void active.mutate()}
        />
      )}
      {active.data?.count === 0 && (
        <EmptyState
          title={t(tab === "goals" ? "agile.planning.no_goals_title" : "agile.planning.no_ideas_title")}
          action={add}
        >
          {t(tab === "goals" ? "agile.planning.no_goals_body" : "agile.planning.no_ideas")}
        </EmptyState>
      )}
      {tab === "goals" && !!goals.data?.count && (
        <GoalList
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          goals={goals.data.results}
          onEdit={(item) => setEditing({ kind: "goals", item })}
          onDelete={(goal) => void remove("goals", goal)}
        />
      )}
      {tab === "ideas" && !!ideas.data?.count && (
        <IdeaBoard
          workspaceSlug={workspaceSlug}
          ideas={ideas.data.results}
          goalTitle={(id) => allGoals.data?.find((goal) => goal.id === id)?.title}
          converting={converting}
          onEdit={(item) => setEditing({ kind: "ideas", item })}
          onDelete={(idea) => void remove("ideas", idea)}
          onMove={move}
          onConvert={(idea) => void convert(idea)}
        />
      )}
      {active.data && (
        <Pager
          page={tab === "goals" ? goalPage : ideaPage}
          next={active.data.next_page}
          onPage={tab === "goals" ? setGoalPage : setIdeaPage}
        />
      )}
      {editing?.kind === "goals" && (
        <AgileDialog
          title={t(editing.item ? "agile.planning.edit_goal" : "agile.planning.new_goal")}
          onClose={() => setEditing(null)}
        >
          <GoalEditor {...dialogProps} initial={editing.item} />
        </AgileDialog>
      )}
      {editing?.kind === "ideas" && (
        <AgileDialog
          title={t(editing.item ? "agile.planning.edit_idea" : "agile.planning.new_idea")}
          onClose={() => setEditing(null)}
        >
          <IdeaEditor {...dialogProps} initial={editing.item} />
        </AgileDialog>
      )}
    </AgilePage>
  );
}
