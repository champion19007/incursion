import { Wallet } from "lucide-react";
import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import useSWR from "swr";
import { formatProjectAmount as amount } from "@/helpers/project-money";
import type { CostRange, ProjectExpense } from "@/services/costs.service";
import { costsService } from "@/services/costs.service";
import {
  planningButton,
  planningPrimaryButton,
  planningTab,
  planningError,
  planningInput,
} from "@/components/planning/styles";
import { FeatureDialog } from "@/components/planning/feature-dialog";
import { BudgetForm, ExpenseForm } from "./cost-forms";

type Props = { workspaceSlug: string; projectId: string };
function Pages({
  page,
  count,
  next,
  onChange,
}: {
  page: number;
  count: number;
  next: number | null;
  onChange: (page: number) => void;
}) {
  const { t } = useTranslation();
  if (page <= 1 && !next) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-13 text-secondary">
      <p>
        Page {page} · {count} total
      </p>
      <div className="flex gap-2">
        <button type="button" className={planningButton} disabled={page <= 1} onClick={() => onChange(page - 1)}>
          {t("agile.costs.previous_page")}
        </button>
        <button type="button" className={planningButton} disabled={!next} onClick={() => onChange(page + 1)}>
          {t("agile.costs.next_page")}
        </button>
      </div>
    </div>
  );
}

export function ProjectCosts({ workspaceSlug, projectId }: Props) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"report" | "expenses">("report");
  const [range, setRange] = useState<CostRange>({});
  const [rangeVersion, setRangeVersion] = useState(0);
  const [expensePage, setExpensePage] = useState(1);
  const [editing, setEditing] = useState<ProjectExpense | null | undefined>();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [budgetEditor, setBudgetEditor] = useState(false);
  const report = useSWR(["project-cost-report", workspaceSlug, projectId, range], () =>
    costsService.report(workspaceSlug, projectId, range)
  );
  const expenses = useSWR(
    report.data?.budget ? ["project-expenses", workspaceSlug, projectId, expensePage, range] : null,
    () => costsService.expenses(workspaceSlug, projectId, expensePage, range)
  );
  function refresh(message: string) {
    setNotice(message);
    setEditing(undefined);
    setBudgetEditor(false);
    void report.mutate();
    void expenses.mutate();
  }
  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      await costsService.removeExpense(workspaceSlug, projectId, deleting);
      setDeleting(null);
      refresh(t("agile.costs.entry_removed"));
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  }
  function applyRange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const start = String(form.get("start_date") ?? "");
    const end = String(form.get("end_date") ?? "");
    setRange({ ...(start ? { start_date: start } : {}), ...(end ? { end_date: end } : {}) });
    setExpensePage(1);
  }
  const budget = report.data?.budget;
  const summary = report.data?.summary;
  return (
    <section
      aria-label={t("agile.costs.page_label")}
      className="h-full min-w-0 overflow-y-auto px-4 pt-4 pb-8 md:px-[26px]"
    >
      <div className="w-full space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-18 font-bold text-primary">{t("agile.costs.heading")}</h1>
            <p className="mt-1 text-13 text-secondary">
              Compare the project budget with recorded expenses. Only project administrators can view or change costs.
            </p>
          </div>
          {budget && (
            <button type="button" className={planningButton} onClick={() => setBudgetEditor(true)}>
              {t("agile.costs.edit_budget")}
            </button>
          )}
        </header>
        {report.isLoading && (
          <p role="status" className="text-13 text-secondary">
            {t("agile.costs.loading")}
          </p>
        )}
        {report.error ? (
          <div role="alert" className="space-y-2 text-13 text-primary">
            <p>{t("agile.costs.costs_failed")}</p>
            <button type="button" className={planningButton} onClick={() => void report.mutate()}>
              {t("agile.costs.retry_costs")}
            </button>
          </div>
        ) : (
          report.data && (
            <>
              {notice && (
                <p role="status" className="text-13 text-primary">
                  {notice}
                </p>
              )}
              {error && (
                <p role="alert" className="text-13 text-primary">
                  {error}
                </p>
              )}
              {!budget ? (
                // The same empty state as Views, Goals and Boards: icon, what it is for, the next step.
                <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-subtle px-6 py-10 text-center">
                  <span className="grid size-10 place-items-center rounded-lg bg-layer-2 text-secondary">
                    <Wallet className="size-5" />
                  </span>
                  <div>
                    <h2 className="text-14 font-bold text-primary">{t("agile.costs.set_budget_title")}</h2>
                    <p className="mt-1 max-w-xl text-13 leading-6 text-secondary">
                      Choose a currency and a planned amount to start comparing expenses with your budget.
                    </p>
                  </div>
                  <button type="button" className={planningPrimaryButton} onClick={() => setBudgetEditor(true)}>
                    {t("agile.costs.set_budget")}
                  </button>
                </div>
              ) : (
                <>
                  <nav aria-label={t("agile.costs.views")} className="flex gap-6 border-b border-subtle">
                    {(["report", "expenses"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        disabled={editing !== undefined || busy}
                        aria-pressed={tab === value}
                        className={planningTab}
                        onClick={() => {
                          setTab(value);
                          setDeleting(null);
                          setError(null);
                        }}
                      >
                        {t(`agile.costs.tab_${value}`)}
                      </button>
                    ))}
                  </nav>
                  {tab === "expenses" && (
                    <button
                      type="button"
                      className={planningPrimaryButton}
                      onClick={() => {
                        setEditing(null);
                        setNotice("");
                      }}
                    >
                      {t("agile.costs.new_expense")}
                    </button>
                  )}
                  <form
                    key={rangeVersion}
                    onSubmit={applyRange}
                    aria-label={t("agile.costs.date_range")}
                    className="flex flex-wrap items-end gap-3 rounded-md bg-layer-1 p-3"
                  >
                    <label className="block space-y-1 text-13 text-primary">
                      From date (optional)
                      <input
                        type="date"
                        name="start_date"
                        defaultValue={range.start_date ?? ""}
                        className={planningInput}
                      />
                    </label>
                    <label className="block space-y-1 text-13 text-primary">
                      To date (optional)
                      <input
                        type="date"
                        name="end_date"
                        defaultValue={range.end_date ?? ""}
                        className={planningInput}
                      />
                    </label>
                    <button type="submit" className={planningButton}>
                      {t("agile.costs.apply_dates")}
                    </button>
                    <button
                      type="button"
                      className={planningButton}
                      onClick={() => {
                        setRange({});
                        setExpensePage(1);
                        setRangeVersion((value) => value + 1);
                      }}
                    >
                      {t("agile.costs.all_dates")}
                    </button>
                  </form>
                  <p className="text-13 text-secondary">
                    {range.start_date || range.end_date
                      ? t("agile.costs.range", {
                          start: range.start_date ?? t("agile.costs.earliest"),
                          end: range.end_date ?? t("agile.costs.latest"),
                        })
                      : t("agile.costs.range_all")}
                  </p>
                  {tab === "report" && summary && (
                    <section
                      aria-label={t("agile.costs.summary")}
                      className="grid gap-6 border-b border-subtle py-5 sm:grid-cols-3"
                    >
                      {[
                        [t("agile.costs.planned_budget"), budget.planned_amount],
                        [t("agile.costs.expense_cost"), summary.expense_cost],
                        [t("agile.costs.remaining"), summary.remaining],
                      ].map(([label, value]) => (
                        <div key={label} className="min-w-0">
                          <h2 className="text-13 text-secondary">{label}</h2>
                          <p className="mt-2 text-20 font-semibold break-words text-primary">
                            {amount(budget.currency, value)}
                          </p>
                        </div>
                      ))}
                    </section>
                  )}
                  {tab === "expenses" && (
                    <>
                      {editing !== undefined && (
                        <FeatureDialog
                          title={editing ? t("agile.costs.edit_expense") : t("agile.costs.new_expense")}
                          onClose={() => setEditing(undefined)}
                        >
                          <ExpenseForm
                            key={editing?.id ?? "new"}
                            workspaceSlug={workspaceSlug}
                            projectId={projectId}
                            currency={budget.currency}
                            initial={editing ?? undefined}
                            onSaved={() => refresh(t("agile.costs.expense_saved"))}
                            onCancel={() => setEditing(undefined)}
                          />
                        </FeatureDialog>
                      )}
                      {expenses.isLoading && (
                        <p role="status" className="text-13 text-secondary">
                          {t("agile.costs.loading_expenses")}
                        </p>
                      )}
                      {expenses.error ? (
                        <div role="alert" className="space-y-2 text-13 text-primary">
                          <p>{t("agile.costs.expenses_failed")}</p>
                          <button type="button" className={planningButton} onClick={() => void expenses.mutate()}>
                            {t("agile.costs.retry_expenses")}
                          </button>
                        </div>
                      ) : (
                        expenses.data && (
                          <>
                            {expenses.data.count === 0 && (
                              <p className="text-13 text-secondary">{t("agile.costs.no_expenses")}</p>
                            )}
                            <ul className="divide-y divide-(--border-subtle)">
                              {expenses.data.results.map((expense) => (
                                <li key={expense.id} className="space-y-2 py-4 text-13 text-primary">
                                  <div className="flex flex-wrap justify-between gap-2">
                                    <p className="font-medium break-words">{expense.description}</p>
                                    <p>{amount(budget.currency, expense.amount)}</p>
                                  </div>
                                  <p className="text-secondary">
                                    {expense.spent_on}
                                    {expense.category ? ` · ${expense.category}` : ""}
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      disabled={editing !== undefined}
                                      aria-label={t("agile.costs.edit_expense_named", {
                                        description: expense.description,
                                      })}
                                      className={planningButton}
                                      onClick={() => setEditing(expense)}
                                    >
                                      {t("agile.costs.edit")}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={editing !== undefined}
                                      aria-label={t("agile.costs.remove_expense_named", {
                                        description: expense.description,
                                      })}
                                      className={planningButton}
                                      onClick={() => setDeleting(expense.id)}
                                    >
                                      {t("agile.costs.remove")}
                                    </button>
                                  </div>
                                </li>
                              ))}
                            </ul>
                            {expenses.data.count > 0 && (
                              <Pages
                                page={expensePage}
                                count={expenses.data.count}
                                next={expenses.data.next_page}
                                onChange={setExpensePage}
                              />
                            )}
                          </>
                        )
                      )}
                    </>
                  )}
                  {deleting && (
                    <section role="alert" className="space-y-3 rounded border border-strong p-4 text-13 text-primary">
                      <p>Remove this expense?</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busy} className={planningButton} onClick={() => void remove()}>
                          {t("agile.costs.confirm_removal")}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          className={planningButton}
                          onClick={() => setDeleting(null)}
                        >
                          {t("agile.costs.cancel_removal")}
                        </button>
                      </div>
                    </section>
                  )}
                </>
              )}
            </>
          )
        )}
        {budgetEditor && report.data && (
          <FeatureDialog
            title={budget ? t("agile.costs.edit_budget_title") : t("agile.costs.set_budget_dialog")}
            onClose={() => setBudgetEditor(false)}
          >
            <BudgetForm
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              budget={budget ?? null}
              onSaved={() => refresh(t("agile.costs.budget_saved"))}
            />
          </FeatureDialog>
        )}
      </div>
    </section>
  );
}
