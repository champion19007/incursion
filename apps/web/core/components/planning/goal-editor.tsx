import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import useSWR from "swr";
import type { GoalStatus, PlanningWorkItem, ProjectGoal } from "@/services/planning.service";
import { planningService } from "@/services/planning.service";
import { goalStatuses, planningButton, planningError, planningInput } from "./styles";

type Props = {
  workspaceSlug: string;
  projectId: string;
  initial?: ProjectGoal;
  onSaved: () => void;
  onCancel: () => void;
};

export function GoalEditor({ workspaceSlug, projectId, initial, onSaved, onCancel }: Props) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState<GoalStatus>(initial?.status ?? "planned");
  const [selected, setSelected] = useState<PlanningWorkItem[]>(initial?.work_items ?? []);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {
    data: items,
    error: loadError,
    isLoading,
  } = useSWR(["planning-work-items", workspaceSlug, projectId, search], () =>
    planningService.workItems(workspaceSlug, projectId, search)
  );

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const targetDate = new FormData(event.currentTarget).get("target_date");
    setSaving(true);
    setError(null);
    try {
      await planningService.saveGoal(
        workspaceSlug,
        projectId,
        {
          title: title.trim(),
          description,
          target_date: typeof targetDate === "string" && targetDate ? targetDate : null,
          status,
          issue_ids: selected.map((item) => item.id),
        },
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
      aria-label={initial ? t("agile.planning.edit_goal") : t("agile.planning.new_goal")}
    >
      <fieldset disabled={saving} className="space-y-4">
        <label className="block space-y-1 text-13 text-primary">
          {t("agile.planning.goal_title")}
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
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1 text-13 text-primary">
            {t("agile.planning.status")}
            <select value={status} onChange={(e) => setStatus(e.target.value as GoalStatus)} className={planningInput}>
              {Object.keys(goalStatuses).map((value) => (
                <option key={value} value={value}>
                  {t(`agile.planning.goal_status.${value}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-13 text-primary">
            Target date (optional)
            <input type="date" name="target_date" defaultValue={initial?.target_date ?? ""} className={planningInput} />
          </label>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-13 font-medium text-primary">Linked work items ({selected.length}/200)</legend>
          <p className="text-13 text-secondary">{t("agile.planning.goal_items_hint")}</p>
          {selected.length > 0 && (
            <ul className="space-y-1">
              {selected.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 text-13 text-primary">
                  <span className="break-words">
                    <span className="whitespace-nowrap">{item.identifier}</span> · {item.name}
                  </span>
                  <button
                    type="button"
                    aria-label={t("agile.planning.unlink_named", { identifier: item.identifier })}
                    onClick={() => setSelected(selected.filter((value) => value.id !== item.id))}
                    className={planningButton}
                  >
                    {t("agile.planning.unlink")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="block space-y-1 text-13 text-primary">
            {t("agile.planning.find_items")}
            <input
              type="search"
              maxLength={255}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={planningInput}
            />
          </label>
          {isLoading && <output className="block text-13 text-secondary">{t("agile.planning.loading_items")}</output>}
          {loadError && (
            <p role="alert" className="text-13 text-primary">
              {t("agile.planning.items_failed")}
            </p>
          )}
          {items && (
            <div className="max-h-48 space-y-1 overflow-y-auto rounded border border-strong p-2">
              {items.results.length === 0 && <p className="text-13 text-secondary">{t("agile.planning.no_items")}</p>}
              {items.results.map((item) => (
                <label key={item.id} className="flex min-h-10 items-center gap-3 text-13 text-primary">
                  <input
                    type="checkbox"
                    checked={selected.some((value) => value.id === item.id)}
                    disabled={selected.length >= 200 && !selected.some((value) => value.id === item.id)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked ? [...selected, item] : selected.filter((value) => value.id !== item.id)
                      )
                    }
                  />
                  <span className="break-words">
                    <span className="whitespace-nowrap">{item.identifier}</span> · {item.name}
                  </span>
                </label>
              ))}
            </div>
          )}
          {items && items.count > items.results.length && (
            <p className="text-13 text-secondary">
              Showing the newest {items.results.length} matches. Search by title or work item number to narrow the list.
            </p>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="text-13 text-primary">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={!title.trim()} className={planningButton}>
            {saving ? t("agile.config.saving") : t("agile.planning.save_goal")}
          </button>
          <button type="button" onClick={onCancel} className={planningButton}>
            {t("agile.planning.cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
