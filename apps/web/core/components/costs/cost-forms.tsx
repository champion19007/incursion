// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { format } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { CustomSearchSelect } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { FormEnd, agileField, agileHint, agileInput } from "@/components/agile/primitives";
import { useSave } from "@/components/planning/use-save";
import { formatProjectAmount } from "@/helpers/project-money";
import { costsService } from "@/services/costs.service";
import type { CategoryBudget, ProjectBudget, ProjectExpense } from "@/services/costs.service";
import { fromCents, toCents } from "./cost-breakdown";

type Props = { workspaceSlug: string; projectId: string; onSaved: () => Promise<void>; onCancel: () => void };

const MOST = { min: 0, max: 1e12, step: "0.01", type: "number", inputMode: "decimal" } as const;

/** "EUR · Euro" for every currency the browser knows. */
const currencyOptions = () => {
  const names = new Intl.DisplayNames(undefined, { type: "currency" });
  return Intl.supportedValuesOf("currency").map((code) => ({
    value: code,
    query: `${code} ${names.of(code)}`,
    content: `${code} · ${names.of(code)}`,
  }));
};

export function BudgetForm({
  workspaceSlug,
  projectId,
  onSaved,
  onCancel,
  budget,
  currencyLocked,
}: Props & { budget: ProjectBudget | null; currencyLocked: boolean }) {
  const { t } = useTranslation();
  const { saving, error, save } = useSave(onSaved);
  const [options] = useState(currencyOptions);
  const [currency, setCurrency] = useState(budget?.currency ?? "");
  const [planned, setPlanned] = useState(budget?.planned_amount ?? "");
  const [start, setStart] = useState(budget?.start_date ?? "");
  // Rows get a key of their own: they have no id, and removing one must not move the others' text.
  const [categories, setCategories] = useState(() =>
    // oxlint-disable-next-line oxc/no-map-spread -- the budget it reads from must not change
    (budget?.category_budgets ?? []).map((item, key) => ({ ...item, key }))
  );
  const change = (key: number, next: Partial<CategoryBudget>) =>
    setCategories((list) => list.map((item) => (item.key === key ? { ...item, ...next } : item)));
  const shared = categories.reduce((sum, item) => sum + toCents(item.amount), 0);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save(() =>
      costsService.budget(workspaceSlug, projectId, {
        currency,
        planned_amount: planned,
        start_date: start || null,
        end_date: String(form.get("end_date") ?? "") || null,
        category_budgets: categories.map((item) => ({ category: item.category.trim(), amount: item.amount || "0" })),
      })
    );
  };

  return (
    <form onSubmit={submit} aria-label={t("agile.costs.budget_label")} className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={agileField}>
          {t("agile.costs.planned_budget")}
          <input
            {...MOST}
            required
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
            autoFocus
            placeholder="25000"
            value={planned}
            onChange={(event) => setPlanned(event.target.value)}
            className={agileInput}
          />
        </label>
        <div className={agileField}>
          {t("agile.costs.currency")}
          <CustomSearchSelect
            value={currency}
            onChange={setCurrency}
            options={options}
            disabled={currencyLocked}
            label={
              <span className={cn("truncate", !currency && "text-placeholder")}>
                {options.find((option) => option.value === currency)?.content ??
                  (currency || t("agile.costs.choose_currency"))}
              </span>
            }
            buttonClassName="h-8 rounded-md border border-subtle bg-layer-1 px-2.5 text-13 font-normal"
            optionsClassName="w-64"
          />
        </div>
        <p className={cn(agileHint, "-mt-2 sm:col-span-2")}>
          {t(currencyLocked ? "agile.costs.currency_locked" : "agile.costs.currency_hint")}
        </p>
        <label className={agileField}>
          {t("agile.costs.starts")}
          <input type="date" value={start} onChange={(event) => setStart(event.target.value)} className={agileInput} />
        </label>
        <label className={agileField}>
          {t("agile.costs.ends")}
          <input
            name="end_date"
            type="date"
            min={start || undefined}
            defaultValue={budget?.end_date ?? ""}
            className={agileInput}
          />
        </label>
        <p className={cn(agileHint, "-mt-2 sm:col-span-2")}>{t("agile.costs.dates_hint")}</p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-13 font-medium text-primary">{t("agile.costs.split_title")}</legend>
        <p className={agileHint}>{t("agile.costs.split_hint")}</p>
        {categories.map((item) => (
          <div key={item.key} className="grid grid-cols-[minmax(0,1fr)_9rem_2rem] items-center gap-2">
            <input
              aria-label={t("agile.costs.category")}
              placeholder={t("agile.costs.category_example")}
              value={item.category}
              maxLength={80}
              pattern=".*\S.*"
              required
              onChange={(event) => change(item.key, { category: event.target.value })}
              className={agileInput}
            />
            <input
              {...MOST}
              aria-label={t("agile.costs.category_amount", { category: item.category })}
              placeholder="0"
              value={item.amount}
              required
              onChange={(event) => change(item.key, { amount: event.target.value })}
              className={cn(agileInput, "text-right tabular-nums")}
            />
            <button
              type="button"
              aria-label={t("agile.costs.remove_category", { category: item.category })}
              onClick={() => setCategories((list) => list.filter((other) => other.key !== item.key))}
              className="grid size-8 cursor-pointer place-items-center rounded-md text-secondary hover:bg-layer-transparent-hover hover:text-danger-primary"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {categories.length < 30 && (
            <Button
              variant="ghost"
              size="lg"
              className="-ml-2"
              prependIcon={<Plus />}
              onClick={() =>
                setCategories((list) => [
                  ...list,
                  { category: "", amount: "", key: Math.max(-1, ...list.map((item) => item.key)) + 1 },
                ])
              }
            >
              {t("agile.costs.add_category")}
            </Button>
          )}
          {categories.length > 0 && currency && (
            <span className={cn("text-12 text-secondary", shared > toCents(planned) && "text-danger-primary")}>
              {t("agile.costs.split_total", {
                amount: formatProjectAmount(currency, fromCents(shared)),
                budget: formatProjectAmount(currency, planned || 0),
              })}
            </span>
          )}
        </div>
      </fieldset>
      <FormEnd error={error} saving={saving} label={t("agile.costs.save_budget")} onCancel={onCancel} />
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
  categories,
}: Props & { currency: string; initial?: ProjectExpense; categories: string[] }) {
  const { t } = useTranslation();
  const { saving, error, save } = useSave(onSaved);
  // oxlint-disable-next-line react/purity -- today's date, read again on every draw
  const today = format(new Date(), "yyyy-MM-dd");

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? "").trim();
    void save(() =>
      costsService.saveExpense(
        workspaceSlug,
        projectId,
        {
          spent_on: read("spent_on"),
          amount: read("amount"),
          category: read("category"),
          description: read("description"),
        },
        initial?.id
      )
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <label className={agileField}>
        {t("agile.costs.expense_description")}
        <input
          name="description"
          maxLength={2000}
          pattern=".*\S.*"
          required
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
          autoFocus
          placeholder={t("agile.costs.expense_example")}
          defaultValue={initial?.description ?? ""}
          className={agileInput}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={agileField}>
          {t("agile.costs.amount_in", { currency })}
          <input {...MOST} name="amount" min="0.01" required defaultValue={initial?.amount} className={agileInput} />
        </label>
        <label className={agileField}>
          {t("agile.costs.expense_date")}
          <input
            name="spent_on"
            type="date"
            required
            max={today}
            defaultValue={initial?.spent_on ?? today}
            className={agileInput}
          />
        </label>
        <label className={agileField}>
          {t("agile.costs.category_optional")}
          <input
            name="category"
            maxLength={80}
            list="expense-categories"
            defaultValue={initial?.category ?? ""}
            className={agileInput}
          />
          <datalist id="expense-categories">
            {categories.map((category) => (
              // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- it has a text; the rule does not look that deep
              <option key={category} value={category} />
            ))}
          </datalist>
        </label>
      </div>
      <FormEnd error={error} saving={saving} label={t("agile.costs.save_expense")} onCancel={onCancel} />
    </form>
  );
}
