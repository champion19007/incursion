import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { CustomSearchSelect } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { FormEnd, agileField, agileInput, agileTextarea } from "@/components/agile/primitives";
import type { IdeaStatus, ProjectIdea } from "@/services/planning.service";
import { planningService } from "@/services/planning.service";
import { IDEA_STATUSES } from "./styles";
import { useSave } from "./use-save";

type Props = {
  workspaceSlug: string;
  projectId: string;
  initial?: ProjectIdea;
  onSaved: () => void;
  onCancel: () => void;
};

export function IdeaEditor({ workspaceSlug, projectId, initial, onSaved, onCancel }: Props) {
  const { t } = useTranslation();
  const { saving, error, save } = useSave(onSaved);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState<IdeaStatus>(initial?.status ?? "inbox");
  const [goalId, setGoalId] = useState(initial?.goal_id ?? "");
  const goals = useSWR(["all-project-goals", workspaceSlug, projectId], () =>
    planningService.allGoals(workspaceSlug, projectId)
  );
  const goalOptions = [
    { value: "", query: t("agile.planning.no_goal"), content: t("agile.planning.no_goal") },
    ...(goals.data ?? []).map((goal) => ({ value: goal.id, query: goal.title, content: goal.title })),
  ];

  return (
    <form
      className="flex flex-col gap-4"
      aria-label={initial ? t("agile.planning.edit_idea") : t("agile.planning.new_idea")}
      onSubmit={(event) => {
        event.preventDefault();
        void save(() =>
          planningService.saveIdea(
            workspaceSlug,
            projectId,
            { title: title.trim(), description, status, goal_id: goalId || null },
            initial?.id
          )
        );
      }}
    >
      <label className={agileField}>
        {t("agile.planning.idea_title")}
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
          autoFocus
          required
          maxLength={255}
          placeholder={t("agile.planning.idea_example")}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className={agileInput}
        />
      </label>
      <label className={agileField}>
        {t("agile.planning.description")}
        <textarea
          maxLength={10000}
          rows={4}
          placeholder={t("agile.planning.idea_description_example")}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className={agileTextarea}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={agileField}>
          {t("agile.planning.status")}
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as IdeaStatus)}
            className={agileInput}
          >
            {IDEA_STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(`agile.planning.idea_status.${value}`)}
              </option>
            ))}
          </select>
        </label>
        <div className={agileField}>
          {t("agile.planning.linked_goal")}
          <CustomSearchSelect
            value={goalId}
            onChange={setGoalId}
            options={goalOptions}
            label={
              <span className={cn("truncate", !goalId && "text-placeholder")}>
                {goalOptions.find((option) => option.value === goalId)?.content ?? t("agile.planning.current_goal")}
              </span>
            }
            buttonClassName="h-8 rounded-md border border-subtle bg-layer-1 px-2.5 text-13 font-normal"
            optionsClassName="w-64"
          />
        </div>
      </div>
      <FormEnd
        error={error ?? (goals.error ? t("agile.planning.goals_failed") : null)}
        saving={saving}
        disabled={!title.trim()}
        label={t("agile.planning.save_idea")}
        onCancel={onCancel}
      />
    </form>
  );
}
