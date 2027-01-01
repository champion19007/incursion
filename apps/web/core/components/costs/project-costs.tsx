// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { format } from "date-fns";
import { observer } from "mobx-react";
import { Plus } from "lucide-react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { AlertModalCore } from "@incursion/ui";
import {
  AgileDialog,
  AgileHeading,
  AgilePage,
  EmptyState,
  ListLoading,
  LoadFailed,
  PageTabs,
} from "@/components/agile/primitives";
import { planningError } from "@/components/planning/styles";
import { costsService } from "@/services/costs.service";
import type { CostRange, ProjectExpense } from "@/services/costs.service";
import { budgetHealth, spentWithin } from "./cost-breakdown";
import { BudgetForm, ExpenseForm } from "./cost-forms";
import { PeriodPicker } from "./cost-period";
import { CategoryTable, HealthCards, LargestExpenses, MonthBars, SpendChart } from "./cost-report";
import { ExpenseList } from "./expense-list";

/** Every expense of the project, all pages. */
// ponytail: loads every page; fine for a project's expenses, add server totals if lists grow to thousands.
async function allExpenses(slug: string, projectId: string) {
  const results: ProjectExpense[] = [];
  for (let page: number | null = 1; page;) {
    // oxlint-disable-next-line no-await-in-loop -- each page names the next
    const data = await costsService.expenses(slug, projectId, page);
    results.push(...data.results);
    page = data.next_page;
  }
  return results;
}

const TABS = ["report", "expenses"] as const;

type Props = { workspaceSlug: string; projectId: string };

/** What the project may cost and what it has cost: an overview, and the list of expenses behind it. */
export const ProjectCosts = observer(function ProjectCosts({ workspaceSlug, projectId }: Props) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<(typeof TABS)[number]>("report");
  const [range, setRange] = useState<CostRange>({});
  const [budgetOpen, setBudgetOpen] = useState(false);
  /** "new": a new expense; an expense: that one, to change. */
  const [editing, setEditing] = useState<ProjectExpense | "new" | null>(null);
  const [deleting, setDeleting] = useState<ProjectExpense | null>(null);
  const [busy, setBusy] = useState(false);

  const report = useSWR(["project-budget", workspaceSlug, projectId], () =>
    costsService.report(workspaceSlug, projectId)
  );
  const budget = report.data?.budget;
  const expenses = useSWR(budget ? ["project-expenses", workspaceSlug, projectId] : null, () =>
    allExpenses(workspaceSlug, projectId)
  );
  const all = expenses.data ?? [];
  const shown = spentWithin(all, range);
  const categories = [
    ...new Set([
      ...(budget?.category_budgets ?? []).map((item) => item.category),
      ...all.map((expense) => expense.category.trim()).filter(Boolean),
    ]),
  ];

  const saved = async (message: string) => {
    setToast({ type: TOAST_TYPE.SUCCESS, title: message });
    await Promise.all([report.mutate(), expenses.mutate()]);
    setBudgetOpen(false);
    setEditing(null);
  };
  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await costsService.removeExpense(workspaceSlug, projectId, deleting.id);
      setToast({ type: TOAST_TYPE.SUCCESS, title: t("agile.costs.expense_deleted") });
      await expenses.mutate();
    } catch (cause) {
      setToast({ type: TOAST_TYPE.ERROR, title: t("agile.costs.not_deleted"), message: planningError(cause) });
    }
    setDeleting(null);
    setBusy(false);
  };

  const newExpense = (
    <Button variant="primary" size="xl" prependIcon={<Plus />} onClick={() => setEditing("new")}>
      {t("agile.costs.new_expense")}
    </Button>
  );
  const today = format(new Date(), "yyyy-MM-dd");
  const health = budget && budgetHealth(all, budget, today);

  return (
    <AgilePage>
      <AgileHeading title={t("agile.costs.heading")} description={t("agile.costs.purpose")}>
        {budget && (
          <>
            <Button variant="secondary" size="xl" onClick={() => setBudgetOpen(true)}>
              {t("agile.costs.edit_budget")}
            </Button>
            {newExpense}
          </>
        )}
      </AgileHeading>

      {report.isLoading && <ListLoading />}
      {report.error && !report.data && (
        <LoadFailed message={t("agile.costs.costs_failed")} onRetry={() => void report.mutate()} />
      )}
      {report.data && !budget && (
        <EmptyState
          title={t("agile.costs.set_budget_title")}
          action={
            <Button variant="primary" size="xl" onClick={() => setBudgetOpen(true)}>
              {t("agile.costs.set_budget")}
            </Button>
          }
        >
          {t("agile.costs.set_budget_body")}
        </EmptyState>
      )}

      {budget && health && (
        <>
          <PageTabs
            label={t("agile.costs.views")}
            tabs={TABS.map((key) => ({
              key,
              label: t(`agile.costs.tab_${key}`),
              count: key === "expenses" ? all.length : undefined,
            }))}
            value={tab}
            onChange={setTab}
          />
          {expenses.isLoading && <ListLoading />}
          {expenses.error && !expenses.data && (
            <LoadFailed message={t("agile.costs.expenses_failed")} onRetry={() => void expenses.mutate()} />
          )}
          {expenses.data && all.length === 0 && (
            <div className="flex flex-col gap-4">
              {tab === "report" && <HealthCards budget={budget} health={health} />}
              <EmptyState title={t("agile.costs.no_expenses_title")} action={newExpense}>
                {t("agile.costs.no_expenses_body")}
              </EmptyState>
            </div>
          )}
          {all.length > 0 && tab === "report" && (
            <div className="flex flex-col gap-4">
              <HealthCards budget={budget} health={health} />
              <SpendChart budget={budget} expenses={all} health={health} today={today} />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-14 font-semibold text-primary">{t("agile.costs.where_it_went")}</h2>
                <PeriodPicker value={range} onChange={setRange} />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <CategoryTable budget={budget} expenses={shown} />
                <LargestExpenses budget={budget} expenses={shown} />
              </div>
              <MonthBars budget={budget} expenses={shown} />
            </div>
          )}
          {all.length > 0 && tab === "expenses" && (
            <ExpenseList
              currency={budget.currency}
              expenses={shown}
              categories={categories}
              range={range}
              onRange={setRange}
              onEdit={setEditing}
              onDelete={setDeleting}
            />
          )}
        </>
      )}

      {budgetOpen && report.data && (
        <AgileDialog
          title={budget ? t("agile.costs.edit_budget_title") : t("agile.costs.set_budget_dialog")}
          onClose={() => setBudgetOpen(false)}
        >
          <BudgetForm
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            budget={budget ?? null}
            currencyLocked={all.length > 0}
            onSaved={() => saved(t("agile.costs.budget_saved"))}
            onCancel={() => setBudgetOpen(false)}
          />
        </AgileDialog>
      )}
      {editing && budget && (
        <AgileDialog
          title={editing === "new" ? t("agile.costs.new_expense") : t("agile.costs.edit_expense")}
          onClose={() => setEditing(null)}
        >
          <ExpenseForm
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            currency={budget.currency}
            categories={categories}
            initial={editing === "new" ? undefined : editing}
            onSaved={() => saved(t("agile.costs.expense_saved"))}
            onCancel={() => setEditing(null)}
          />
        </AgileDialog>
      )}
      <AlertModalCore
        isOpen={deleting !== null}
        handleClose={() => setDeleting(null)}
        handleSubmit={() => void remove()}
        isSubmitting={busy}
        title={t("agile.costs.delete_title")}
        content={t("agile.costs.delete_body", { description: deleting?.description ?? "" })}
      />
    </AgilePage>
  );
});
