import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import useSWR from "swr";
import { planningService } from "@/services/planning.service";
import type { BoardCard, CardInput, ProjectBoard } from "@/services/boards.service";
import { boardsService } from "@/services/boards.service";
import { planningButton, planningError, planningInput } from "@/components/planning/styles";

type Props = {
  workspaceSlug: string;
  projectId: string;
  board: ProjectBoard;
  initial?: BoardCard;
  onSaved: () => void;
  onCancel: () => void;
};

export function BoardCardEditor({ workspaceSlug, projectId, board, initial, onSaved, onCancel }: Props) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [issueId, setIssueId] = useState(initial?.issue_id ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = useSWR(["board-work-items", workspaceSlug, projectId, search], () =>
    planningService.workItems(workspaceSlug, projectId, search)
  );

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const properties: CardInput["properties"] = {};
    for (const field of board.fields) {
      const value = form.get(`prop_${field.id}`);
      properties[field.id] =
        field.type === "checkbox"
          ? value === "on"
          : value === "" || value === null
            ? null
            : field.type === "number"
              ? Number(value)
              : String(value);
    }
    setSaving(true);
    setError(null);
    try {
      await boardsService.saveCard(
        workspaceSlug,
        projectId,
        board.id,
        {
          title: String(form.get("title") ?? "").trim(),
          description: String(form.get("description") ?? ""),
          properties,
          issue_id: issueId || null,
          is_archived: form.get("archived") === "on",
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
      aria-label={initial ? t("agile.boards.edit_card_label") : t("agile.boards.new_card_label")}
      className="space-y-4 rounded border border-strong bg-surface-1 p-4"
    >
      <fieldset disabled={saving} className="space-y-4">
        <label className="text-sm block space-y-1 text-primary">
          {t("agile.boards.card_title")}
          <input name="title" required maxLength={255} defaultValue={initial?.title ?? ""} className={planningInput} />
        </label>
        <label className="text-sm block space-y-1 text-primary">
          {t("agile.boards.description")}
          <textarea
            name="description"
            maxLength={10000}
            rows={3}
            defaultValue={initial?.description ?? ""}
            className={planningInput}
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          {board.fields.map((field) => (
            <label key={field.id} className="text-sm block space-y-1 text-primary">
              {field.name}
              {field.type === "select" ? (
                <select
                  name={`prop_${field.id}`}
                  defaultValue={String(initial?.properties[field.id] ?? "")}
                  className={planningInput}
                >
                  <option value="">{t("agile.boards.not_set")}</option>
                  {field.options?.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              ) : field.type === "checkbox" ? (
                <input
                  type="checkbox"
                  name={`prop_${field.id}`}
                  defaultChecked={initial?.properties[field.id] === true}
                  className="ml-3 size-4"
                />
              ) : (
                <input
                  name={`prop_${field.id}`}
                  type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
                  step={field.type === "number" ? "any" : undefined}
                  min={field.type === "number" ? -1e12 : undefined}
                  max={field.type === "number" ? 1e12 : undefined}
                  maxLength={field.type === "text" ? 2000 : undefined}
                  defaultValue={String(initial?.properties[field.id] ?? "")}
                  className={planningInput}
                />
              )}
            </label>
          ))}
        </div>
        <label className="text-sm block space-y-1 text-primary">
          Find work item to link (optional)
          <input
            type="search"
            maxLength={255}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={planningInput}
          />
        </label>
        <label className="text-sm block space-y-1 text-primary">
          {t("agile.boards.linked_item")}
          <select value={issueId} onChange={(event) => setIssueId(event.target.value)} className={planningInput}>
            <option value="">{t("agile.boards.no_work_item")}</option>
            {issueId && !items.data?.results.some((item) => item.id === issueId) && (
              <option value={issueId}>{initial?.work_item?.identifier ?? t("agile.boards.current_linked")}</option>
            )}
            {items.data?.results.map((item) => (
              <option key={item.id} value={item.id}>
                {item.identifier} · {item.name}
              </option>
            ))}
          </select>
        </label>
        {items.error && (
          <p role="alert" className="text-sm text-primary">
            {t("agile.boards.items_failed")}
          </p>
        )}
        {items.data && items.data.count > items.data.results.length && (
          <p className="text-sm text-secondary">{t("agile.boards.search_items_hint")}</p>
        )}
        <label className="text-sm flex min-h-10 items-center gap-3 text-primary">
          <input type="checkbox" name="archived" defaultChecked={initial?.is_archived ?? false} />
          {t("agile.boards.archived")}
        </label>
        {error && (
          <p role="alert" className="text-sm text-primary">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={planningButton}>
            {saving ? t("agile.config.saving") : t("agile.boards.save_card")}
          </button>
          <button type="button" onClick={onCancel} className={planningButton}>
            {t("agile.boards.cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
