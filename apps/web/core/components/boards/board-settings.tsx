import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import type { BoardField, ProjectBoard } from "@/services/boards.service";
import { boardsService } from "@/services/boards.service";
import { planningButton, planningError, planningInput } from "@/components/planning/styles";

type Props = { workspaceSlug: string; projectId: string; board: ProjectBoard; onSaved: () => void };

export function BoardSettings({ workspaceSlug, projectId, board, onSaved }: Props) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<BoardField["type"]>("text");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function metadata(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError(null);
    try {
      await boardsService.update(workspaceSlug, projectId, board.id, {
        name: String(form.get("name") ?? "").trim(),
        description: String(form.get("description") ?? ""),
        is_archived: form.get("archived") === "on",
      });
      onSaved();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setSaving(false);
    }
  }
  async function addField(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const field: BoardField = {
      id: `field_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`,
      name: String(form.get("field_name") ?? "").trim(),
      type: kind,
    };
    if (kind === "select")
      field.options = String(form.get("options") ?? "")
        .split("\n")
        .map((value) => value.trim())
        .filter(Boolean);
    setSaving(true);
    setError(null);
    try {
      await boardsService.update(workspaceSlug, projectId, board.id, { fields: [...board.fields, field] });
      formElement.reset();
      setKind("text");
      onSaved();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-6">
      <form onSubmit={metadata} aria-label={t("agile.boards.settings")} className="space-y-3">
        <fieldset disabled={saving} className="space-y-3">
          <label className="text-sm block space-y-1 text-primary">
            {t("agile.boards.board_name")}
            <input name="name" required maxLength={255} defaultValue={board.name} className={planningInput} />
          </label>
          <label className="text-sm block space-y-1 text-primary">
            {t("agile.boards.board_description")}
            <textarea
              name="description"
              rows={2}
              maxLength={10000}
              defaultValue={board.description}
              className={planningInput}
            />
          </label>
          <label className="text-sm flex min-h-10 items-center gap-3 text-primary">
            <input type="checkbox" name="archived" defaultChecked={board.is_archived} />
            Archive board (restore here to resume editing cards)
          </label>
          <button type="submit" className={planningButton}>
            {saving ? t("agile.config.saving") : t("agile.boards.save_settings")}
          </button>
        </fieldset>
      </form>
      <form onSubmit={addField} aria-label={t("agile.boards.add_property_label")} className="space-y-3">
        <h2 className="font-medium text-primary">Card properties ({board.fields.length}/20)</h2>
        <p className="text-sm text-secondary">{t("agile.boards.property_hint")}</p>
        <ul className="text-sm space-y-1 text-secondary">
          {board.fields.map((field) => (
            <li key={field.id}>
              {field.name} · {field.type}
            </li>
          ))}
        </ul>
        <fieldset disabled={saving || board.fields.length >= 20 || board.is_archived} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm block space-y-1 text-primary">
              {t("agile.boards.property_name")}
              <input name="field_name" maxLength={80} required className={planningInput} />
            </label>
            <label className="text-sm block space-y-1 text-primary">
              {t("agile.boards.property_type")}
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value as BoardField["type"])}
                className={planningInput}
              >
                {["text", "number", "date", "select", "checkbox"].map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {kind === "select" && (
            <label className="text-sm block space-y-1 text-primary">
              Choices (one per line, up to 30)
              <textarea name="options" required rows={3} className={planningInput} />
            </label>
          )}
          <button type="submit" className={planningButton}>
            {saving ? t("agile.config.saving") : t("agile.boards.add_property")}
          </button>
        </fieldset>
      </form>
      {error && (
        <p role="alert" className="text-sm text-primary">
          {error}
        </p>
      )}
    </div>
  );
}
