import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import useSWR from "swr";
import { formatProjectAmount as amount } from "@/helpers/project-money";
import type { CostRange, ProjectExpense } from "@/services/costs.service";
import { costsService } from "@/services/costs.service";
import { formatDuration } from "@/components/time-tracking/helpers";
import {
  planningButton,
  planningPrimaryButton,
  planningTab,
  planningError,
  planningInput,
} from "@/components/planning/styles";
import { FeatureDialog } from "@/components/planning/feature-dialog";
import { BudgetForm, ExpenseForm, RateForm } from "./cost-forms";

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
  const [tab, setTab] = useState<"report" | "rates" | "expenses">("report");
  const [range, setRange] = useState<CostRange>({});
  const [rangeVersion, setRangeVersion] = useState(0);
  const [ratePage, setRatePage] = useState(1);
  const [expensePage, setExpensePage] = useState(1);
  const [editing, setEditing] = useState<ProjectExpense | null | undefined>();
  const [deleting, setDeleting] = useState<{ type: "rate" | "expense"; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [budgetEditor, setBudgetEditor] = useState(false);
  const [rateEditor, setRateEditor] = useState(false);
  const report = useSWR(["project-cost-report", workspaceSlug, projectId, range], () =>
    costsService.report(workspaceSlug, projectId, range)
  );
  const rates = useSWR(report.data?.budget ? ["cost-rates", workspaceSlug, projectId, ratePage] : null, () =>
    costsService.rates(workspaceSlug, projectId, ratePage)
  );
  const expenses = useSWR(
    report.data?.budget ? ["project-expenses", workspaceSlug, projectId, expensePage, range] : null,
    () => costsService.expenses(workspaceSlug, projectId, expensePage, range)
  );
  function refresh(message: string) {
    setNotice(message);
    setEditing(undefined);
    setBudgetEditor(false);
    setRateEditor(false);
    void report.mutate();
    void rates.mutate();
    void expenses.mutate();
  }
  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      if (deleting.type === "rate") await costsService.removeRate(workspaceSlug, projectId, deleting.id);
      else await costsService.removeExpense(workspaceSlug, projectId, deleting.id);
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
    <section aria-label={t("agile.costs.page_label")} className="h-full min-w-0 overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-18 font-semibold text-primary">{t("agile.costs.heading")}</h1>
            <p className="mt-1 text-13 text-secondary">{t("agile.costs.intro")}</p>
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
                <div className="rounded-md border border-subtle p-6 sm:p-8">
                  <h2 className="text-14 font-medium text-primary">{t("agile.costs.set_budget_title")}</h2>
                  <p className="mt-2 max-w-xl text-13 leading-6 text-secondary">{t("agile.costs.set_budget_body")}</p>
                  <button
                    type="button"
                    className={`${planningPrimaryButton} mt-5`}
                    onClick={() => setBudgetEditor(true)}
                  >
                    {t("agile.costs.set_budget")}
                  </button>
                </div>
              ) : (
                <>
                  <nav aria-label={t("agile.costs.views")} className="flex gap-6 border-b border-subtle">
                    {(["report", "rates", "expenses"] as const).map((value) => (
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
                  {tab === "rates" && (
                    <button type="button" className={planningPrimaryButton} onClick={() => setRateEditor(true)}>
                      {t("agile.costs.add_rate")}
                    </button>
                  )}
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
                  {tab !== "rates" && (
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
                  )}
                  <p className="text-13 text-secondary">
                    {tab === "rates"
                      ? t("agile.costs.rate_history")
                      : range.start_date || range.end_date
                        ? t("agile.costs.range", {
                            start: range.start_date ?? t("agile.costs.earliest"),
                            end: range.end_date ?? t("agile.costs.latest"),
                          })
                        : t("agile.costs.range_all")}{" "}
                    {t("agile.costs.labor_note")}
                  </p>
                  {tab === "report" && summary && (
                    <>
                      {summary.unpriced_minutes > 0 && (
                        <p role="note" className="rounded border border-strong p-3 text-13 font-medium text-primary">
                          {t("agile.costs.unpriced_warning", { duration: formatDuration(summary.unpriced_minutes) })}
                        </p>
                      )}
                      <section aria-label={t("agile.costs.summary")} className="space-y-6">
                        <div className="grid gap-6 border-b border-subtle py-5 sm:grid-cols-3">
                          {[
                            [t("agile.costs.planned_budget"), budget.planned_amount],
                            [t("agile.costs.known_cost"), summary.known_cost],
                            [t("agile.costs.remaining"), summary.remaining],
                          ].map(([label, value]) => (
                            <div key={label} className="min-w-0">
                              <h2 className="text-13 text-secondary">{label}</h2>
                              <p className="mt-2 text-20 font-semibold break-words text-primary">
                                {amount(budget.currency, value)}
                              </p>
                            </div>
                          ))}
                        </div>
                        <div>
                          <h2 className="font-medium text-primary">{t("agile.costs.breakdown")}</h2>
                          <dl className="mt-2 divide-y divide-(--border-subtle) text-13 text-primary">
                            {[
                              [t("agile.costs.labor_cost"), amount(budget.currency, summary.labor_cost)],
                              [t("agile.costs.expense_cost"), amount(budget.currency, summary.expense_cost)],
                              [t("agile.costs.minutes"), formatDuration(summary.minutes)],
                              [t("agile.costs.unpriced"), formatDuration(summary.unpriced_minutes)],
                            ].map(([label, value]) => (
                              <div key={label} className="flex flex-wrap justify-between gap-2 py-3">
                                <dt className="text-secondary">{label}</dt>
                                <dd className="font-medium break-words">{value}</dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      </section>
                    </>
                  )}
                  {tab === "rates" && (
                    <>
                      {rates.isLoading && (
                        <p role="status" className="text-13 text-secondary">
                          {t("agile.costs.loading_rates")}
                        </p>
                      )}
                      {rates.error ? (
                        <div role="alert" className="space-y-2 text-13 text-primary">
                          <p>{t("agile.costs.rates_failed")}</p>
                          <button type="button" className={planningButton} onClick={() => void rates.mutate()}>
                            {t("agile.costs.retry_rates")}
                          </button>
                        </div>
                      ) : (
                        rates.data && (
                          <>
                            {rates.data.count === 0 && (
                              <p className="text-13 text-secondary">{t("agile.costs.no_rates")}</p>
                            )}
                            <ul className="divide-y divide-(--border-subtle)">
                              {rates.data.results.map((rate) => (
                                <li
                                  key={rate.id}
                                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-13 text-primary"
                                >
                                  <div>
                                    <p className="font-medium">{rate.member_name || rate.member_id}</p>
                                    <p>
                                      {amount(budget.currency, rate.hourly_rate)} per hour · Effective{" "}
                                      {rate.effective_from}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    className={planningButton}
                                    onClick={() => setDeleting({ type: "rate", id: rate.id })}
                                  >
                                    {t("agile.costs.remove_rate")}
                                  </button>
                                </li>
                              ))}
                            </ul>
                            {rates.data.count > 0 && (
                              <Pages
                                page={ratePage}
                                count={rates.data.count}
                                next={rates.data.next_page}
                                onChange={setRatePage}
                              />
                            )}
                          </>
                        )
                      )}
                    </>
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
                                      onClick={() => setDeleting({ type: "expense", id: expense.id })}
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
                      <p>
                        Remove this {deleting.type === "rate" ? "hourly rate" : "expense"}? Cost estimates will be
                        recalculated.
                      </p>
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
        {rateEditor && budget && report.data && (
          <FeatureDialog title={t("agile.costs.add_rate")} onClose={() => setRateEditor(false)}>
            <RateForm
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              contributors={report.data.contributors}
              currency={budget.currency}
              onSaved={() => refresh(t("agile.costs.rate_added"))}
            />
          </FeatureDialog>
        )}
      </div>
    </section>
  );
}
