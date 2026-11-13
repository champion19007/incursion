import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import useSWR from "swr";
import type { IdeaStatus, ProjectIdea } from "@/services/planning.service";
import { planningService } from "@/services/planning.service";
import { ideaStatuses, planningButton, planningError, planningInput } from "./styles";

type Props = {
  workspaceSlug: string;
  projectId: string;
  initial?: ProjectIdea;
  onSaved: () => void;
  onCancel: () => void;
};

export function IdeaEditor({ workspaceSlug, projectId, initial, onSaved, onCancel }: Props) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState<IdeaStatus>(initial?.status ?? "inbox");
  const [goalId, setGoalId] = useState(initial?.goal_id ?? "");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: goals, error: goalError } = useSWR(["idea-goal-options", workspaceSlug, projectId, search], () =>
    planningService.goals(workspaceSlug, projectId, { search })
  );

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await planningService.saveIdea(
        workspaceSlug,
        projectId,
        { title: title.trim(), description, status, goal_id: goalId || null },
        initial?.id
      );
      onSaved();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={save}
      className="space-y-4 rounded border border-strong bg-surface-1 p-4"
      aria-label={initial ? t("agile.planning.edit_idea") : t("agile.planning.new_idea")}
    >
      <fieldset disabled={saving} className="space-y-4">
        <label className="block space-y-1 text-13 text-primary">
          {t("agile.planning.idea_title")}
          <input
            required
            maxLength={255}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={planningInput}
          />
        </label>
        <label className="block space-y-1 text-13 text-primary">
          {t("agile.planning.description")}
          <textarea
            maxLength={10000}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={planningInput}
          />
        </label>
        <label className="block space-y-1 text-13 text-primary">
          {t("agile.planning.status")}
          <select value={status} onChange={(e) => setStatus(e.target.value as IdeaStatus)} className={planningInput}>
            {Object.keys(ideaStatuses).map((value) => (
              <option key={value} value={value}>
                {t(`agile.planning.idea_status.${value}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-13 text-primary">
          Find a goal (optional)
          <input
            type="search"
            maxLength={255}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={planningInput}
          />
        </label>
        <label className="block space-y-1 text-13 text-primary">
          {t("agile.planning.linked_goal")}
          <select value={goalId} onChange={(e) => setGoalId(e.target.value)} className={planningInput}>
            <option value="">{t("agile.planning.no_goal")}</option>
            {goalId && !goals?.results.some((goal) => goal.id === goalId) && (
              <option value={goalId}>{t("agile.planning.current_goal")}</option>
            )}
            {goals?.results.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.title}
              </option>
            ))}
          </select>
        </label>
        {goals && goals.count > goals.results.length && (
          <p className="text-13 text-secondary">
            Search to find more goals beyond the newest {goals.results.length} matches.
          </p>
        )}
        {goalError && (
          <p role="alert" className="text-13 text-primary">
            {t("agile.planning.goals_failed")}
          </p>
        )}
        {error && (
          <p role="alert" className="text-13 text-primary">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={!title.trim()} className={planningButton}>
            {saving ? t("agile.config.saving") : t("agile.planning.save_idea")}
          </button>
          <button type="button" onClick={onCancel} className={planningButton}>
            {t("agile.planning.cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
