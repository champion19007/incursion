import { useState } from "react";
import { X } from "lucide-react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Checkbox } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { FormEnd, agileField, agileHint, agileInput, agileTextarea } from "@/components/agile/primitives";
import type { GoalStatus, PlanningWorkItem, ProjectGoal } from "@/services/planning.service";
import { planningService } from "@/services/planning.service";
import { GOAL_STATUSES } from "./styles";
import { useSave } from "./use-save";

const MOST_ITEMS = 200;

type Props = {
  workspaceSlug: string;
  projectId: string;
  initial?: ProjectGoal;
  onSaved: () => void;
  onCancel: () => void;
};

export function GoalEditor({ workspaceSlug, projectId, initial, onSaved, onCancel }: Props) {
  const { t } = useTranslation();
  const { saving, error, save } = useSave(onSaved);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState<GoalStatus>(initial?.status ?? "planned");
  const [targetDate, setTargetDate] = useState(initial?.target_date ?? "");
  const [selected, setSelected] = useState<PlanningWorkItem[]>(initial?.work_items ?? []);
  const [search, setSearch] = useState("");
  const items = useSWR(
    ["planning-work-items", workspaceSlug, projectId, search],
    () => planningService.workItems(workspaceSlug, projectId, search),
    { keepPreviousData: true }
  );
  const isLinked = (id: string) => selected.some((item) => item.id === id);
  const unlink = (id: string) => setSelected(selected.filter((item) => item.id !== id));

  return (
    <form
      className="flex flex-col gap-4"
      aria-label={initial ? t("agile.planning.edit_goal") : t("agile.planning.new_goal")}
      onSubmit={(event) => {
        event.preventDefault();
        void save(() =>
          planningService.saveGoal(
            workspaceSlug,
            projectId,
            {
              title: title.trim(),
              description,
              target_date: targetDate || null,
              status,
              issue_ids: selected.map((item) => item.id),
            },
            initial?.id
          )
        );
      }}
    >
      <label className={agileField}>
        {t("agile.planning.goal_title")}
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
          autoFocus
          required
          maxLength={255}
          placeholder={t("agile.planning.goal_example")}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className={agileInput}
        />
      </label>
      <label className={agileField}>
        {t("agile.planning.description")}
        <textarea
          maxLength={10000}
          rows={3}
          placeholder={t("agile.planning.goal_description_example")}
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
            onChange={(event) => setStatus(event.target.value as GoalStatus)}
            className={agileInput}
          >
            {GOAL_STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(`agile.planning.goal_status.${value}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={agileField}>
          {t("agile.planning.target_date")}
          <input
            type="date"
            value={targetDate}
            onChange={(event) => setTargetDate(event.target.value)}
            className={agileInput}
          />
        </label>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-13 font-medium text-primary">
          {t("agile.planning.linked_items")}{" "}
          {selected.length > 0 && <span className="text-tertiary tabular-nums">{selected.length}</span>}
        </legend>
        <p className={agileHint}>{t("agile.planning.goal_items_hint")}</p>
        {selected.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {selected.map((item) => (
              <li
                key={item.id}
                className="flex h-6 max-w-full min-w-0 items-center gap-1 rounded-md bg-layer-2 pr-1 pl-2 text-12 text-primary"
              >
                <span className="truncate">
                  <span className="text-secondary">{item.identifier}</span> {item.name}
                </span>
                <button
                  type="button"
                  aria-label={t("agile.planning.unlink_named", { identifier: item.identifier })}
                  onClick={() => unlink(item.id)}
                  className="grid size-4 shrink-0 place-items-center rounded-sm text-tertiary hover:text-primary"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="overflow-hidden rounded-md border border-subtle">
          <input
            type="search"
            maxLength={255}
            aria-label={t("agile.planning.find_items")}
            placeholder={t("agile.planning.find_items")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            // Enter searches here; it must not save the half-filled goal.
            onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            className={cn(agileInput, "rounded-none border-0 border-b")}
          />
          <div className="h-44 overflow-y-auto p-1">
            {items.error && !items.data && (
              <p role="alert" className="p-2 text-13 text-danger-primary">
                {t("agile.planning.items_failed")}
              </p>
            )}
            {!items.data && !items.error && (
              <output className="block p-2 text-13 text-secondary">{t("agile.planning.loading_items")}</output>
            )}
            {items.data?.results.length === 0 && (
              <p className="p-2 text-13 text-secondary">{t("agile.planning.no_items")}</p>
            )}
            {items.data?.results.map((item) => (
              <label
                key={item.id}
                className="flex h-8 cursor-pointer items-center gap-2.5 rounded-sm px-2 text-13 text-primary hover:bg-layer-transparent-hover"
              >
                <Checkbox
                  checked={isLinked(item.id)}
                  disabled={selected.length >= MOST_ITEMS && !isLinked(item.id)}
                  onChange={(event) => (event.target.checked ? setSelected([...selected, item]) : unlink(item.id))}
                />
                <span className="shrink-0 text-secondary">{item.identifier}</span>
                <span className="truncate">{item.name}</span>
              </label>
            ))}
          </div>
        </div>
        {items.data && items.data.count > items.data.results.length && (
          <p className={agileHint}>{t("agile.planning.more_items", { count: items.data.results.length })}</p>
        )}
      </fieldset>
      <FormEnd
        error={error}
        saving={saving}
        disabled={!title.trim()}
        label={t("agile.planning.save_goal")}
        onCancel={onCancel}
      />
    </form>
  );
}
