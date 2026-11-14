import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { format } from "date-fns";
import type { ProjectBudget, ProjectExpense } from "@/services/costs.service";
import { costsService } from "@/services/costs.service";
import { planningButton, planningPrimaryButton, planningError, planningInput } from "@/components/planning/styles";

type Props = { workspaceSlug: string; projectId: string; onSaved: () => void };

export function BudgetForm({ workspaceSlug, projectId, onSaved, budget }: Props & { budget: ProjectBudget | null }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError(null);
    try {
      await costsService.budget(workspaceSlug, projectId, {
        currency: String(form.get("currency") ?? "").trim(),
        planned_amount: String(form.get("planned_amount") ?? ""),
      });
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
      aria-label={t("agile.costs.budget_label")}
      className="space-y-3 rounded border border-strong p-4"
    >
      <fieldset disabled={saving} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-13 text-primary">
            {t("agile.costs.currency")}
            <input
              name="currency"
              required
              minLength={3}
              maxLength={3}
              pattern="[A-Za-z]{3}"
              placeholder="e.g. INR"
              defaultValue={budget?.currency ?? ""}
              className={planningInput}
            />
          </label>
          <label className="block space-y-1 text-13 text-primary">
            {t("agile.costs.planned_budget")}
            <input
              name="planned_amount"
              type="number"
              min={0}
              max={1e12}
              step="0.01"
              required
              defaultValue={budget?.planned_amount ?? "0"}
              className={planningInput}
            />
          </label>
        </div>
        <p className="text-13 text-secondary">One currency per project. It is locked while any expenses exist.</p>
        {error && (
          <p role="alert" className="text-13 text-primary">
            {error}
          </p>
        )}
        <button type="submit" className={planningPrimaryButton}>
          {saving ? t("agile.config.saving") : t("agile.costs.save_budget")}
        </button>
      </fieldset>
    </form>
  );
}

export function ExpenseForm({
  workspaceSlug,
  projectId,
  onSaved,
  onCancel,
  currency,
  initial,
}: Props & { onCancel: () => void; currency: string; initial?: ProjectExpense }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError(null);
    try {
      await costsService.saveExpense(
        workspaceSlug,
        projectId,
        {
          spent_on: String(form.get("spent_on") ?? ""),
          amount: String(form.get("amount") ?? ""),
          category: String(form.get("category") ?? "").trim(),
          description: String(form.get("description") ?? "").trim(),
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
      aria-label={initial ? t("agile.costs.edit_expense") : t("agile.costs.new_expense")}
      className="space-y-3 rounded border border-strong p-4"
    >
      <fieldset disabled={saving} className="space-y-3">
        <label className="block space-y-1 text-13 text-primary">
          {t("agile.costs.expense_description")}
          <textarea
            name="description"
            rows={2}
            maxLength={2000}
            required
            defaultValue={initial?.description ?? ""}
            className={planningInput}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block min-w-0 space-y-1 text-13 text-primary">
            {t("agile.costs.amount", { currency })}
            <input
              name="amount"
              type="number"
              min="0.01"
              max={1e12}
              step="0.01"
              required
              defaultValue={initial?.amount ?? ""}
              className={planningInput}
            />
          </label>
          <label className="block min-w-0 space-y-1 text-13 text-primary">
            {t("agile.costs.expense_date")}
            <input
              name="spent_on"
              type="date"
              required
              max={format(new Date(), "yyyy-MM-dd")}
              defaultValue={initial?.spent_on ?? format(new Date(), "yyyy-MM-dd")}
              className={planningInput}
            />
          </label>
          <label className="block min-w-0 space-y-1 text-13 text-primary">
            {t("agile.costs.category")}
            <input name="category" maxLength={80} defaultValue={initial?.category ?? ""} className={planningInput} />
          </label>
        </div>
        {error && (
          <p role="alert" className="text-13 text-primary">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={planningPrimaryButton}>
            {saving ? t("agile.config.saving") : t("agile.costs.save_expense")}
          </button>
          <button type="button" className={planningButton} onClick={onCancel}>
            {t("agile.costs.cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
