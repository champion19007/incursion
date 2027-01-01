// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { Download } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { CustomMenu, CustomSelect } from "@incursion/ui";
import { cn, renderFormattedDate } from "@incursion/utils";
import { saveFile } from "@/components/agile/download-csv";
import { EmptyState } from "@/components/agile/primitives";
import { ToolbarSearch } from "@/components/common/labelled-control";
import { formatProjectAmount } from "@/helpers/project-money";
import type { CostRange, ProjectExpense } from "@/services/costs.service";
import { expensesCsv, fromCents, toCents } from "./cost-breakdown";
import { PeriodPicker } from "./cost-period";

const GRID =
  "grid grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,10rem)_8rem_2rem] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)_auto_2rem]";
const PAGE = 50;

type Props = {
  currency: string;
  /** The expenses in the chosen period. */
  expenses: ProjectExpense[];
  categories: string[];
  range: CostRange;
  onRange: (range: CostRange) => void;
  onEdit: (expense: ProjectExpense) => void;
  onDelete: (expense: ProjectExpense) => void;
};

/** Every expense on a line of its own, newest first, with the total of what is shown. */
export function ExpenseList({ currency, expenses, categories, range, onRange, onEdit, onDelete }: Props) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [count, setCount] = useState(PAGE);
  const found = expenses.filter(
    (expense) =>
      expense.description.toLowerCase().includes(search.trim().toLowerCase()) &&
      (!category || expense.category.trim().toLowerCase() === category.toLowerCase())
  );
  const total = fromCents(found.reduce((sum, expense) => sum + toCents(expense.amount), 0));
  const clear = () => {
    setSearch("");
    setCategory("");
    onRange({});
  };

  return (
    <section aria-label={t("agile.costs.tab_expenses")}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ToolbarSearch value={search} onChange={setSearch} placeholder={t("agile.costs.search_expenses")} />
        {categories.length > 0 && (
          <CustomSelect
            value={category}
            label={category || t("agile.costs.all_categories")}
            onChange={setCategory}
            buttonClassName="h-8 rounded-md border border-subtle px-2.5 text-13 font-medium text-primary"
            maxHeight="lg"
          >
            <CustomSelect.Option value="">{t("agile.costs.all_categories")}</CustomSelect.Option>
            {categories.map((name) => (
              <CustomSelect.Option key={name} value={name}>
                {name}
              </CustomSelect.Option>
            ))}
          </CustomSelect>
        )}
        <PeriodPicker value={range} onChange={onRange} />
        <Button
          variant="ghost"
          size="xl"
          className="ml-auto max-md:hidden"
          prependIcon={<Download />}
          disabled={found.length === 0}
          onClick={() =>
            saveFile(new Blob([expensesCsv(found, currency)], { type: "text/csv;charset=utf-8" }), "expenses.csv")
          }
        >
          {t("agile.backlog.download_csv")}
        </Button>
      </div>
      {found.length === 0 ? (
        <EmptyState
          title={t("agile.costs.no_match_title")}
          action={
            <Button variant="secondary" size="xl" onClick={clear}>
              {t("agile.workbench.clear_filters")}
            </Button>
          }
        >
          {t("agile.costs.no_match_body")}
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-lg border border-subtle">
          <div className={cn(GRID, "h-9 border-b border-subtle text-12 text-secondary max-md:hidden")}>
            <span>{t("agile.costs.expense_date")}</span>
            <span>{t("agile.costs.expense_description")}</span>
            <span>{t("agile.costs.category")}</span>
            <span className="text-right">{t("agile.costs.amount")}</span>
          </div>
          <ul>
            {found.slice(0, count).map((expense) => (
              <li
                key={expense.id}
                className={cn(GRID, "min-h-11 border-b border-subtle py-1.5 hover:bg-layer-transparent-hover")}
              >
                <span className="text-13 text-secondary max-md:hidden">{renderFormattedDate(expense.spent_on)}</span>
                <span className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onEdit(expense)}
                    className="block max-w-full cursor-pointer truncate text-left text-13 text-primary hover:underline"
                  >
                    {expense.description}
                  </button>
                  <span className="text-12 text-secondary md:hidden">
                    {[renderFormattedDate(expense.spent_on), expense.category].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="truncate text-13 text-secondary max-md:hidden">{expense.category || "–"}</span>
                <span className="text-right text-13 text-primary tabular-nums">
                  {formatProjectAmount(currency, expense.amount)}
                </span>
                <CustomMenu
                  ellipsis
                  ariaLabel={t("agile.costs.expense_actions", { description: expense.description })}
                  placement="bottom-end"
                  closeOnSelect
                >
                  <CustomMenu.MenuItem onClick={() => onEdit(expense)}>{t("agile.costs.edit")}</CustomMenu.MenuItem>
                  <CustomMenu.MenuItem onClick={() => onDelete(expense)}>{t("agile.costs.delete")}</CustomMenu.MenuItem>
                </CustomMenu>
              </li>
            ))}
          </ul>
          <div className={cn(GRID, "h-10 text-13 font-medium text-primary")}>
            <span className="md:col-span-3">{t("agile.costs.expenses_count", { count: found.length })}</span>
            <span className="text-right tabular-nums">{formatProjectAmount(currency, total)}</span>
          </div>
        </div>
      )}
      {found.length > count && (
        <Button variant="secondary" size="xl" className="mx-auto mt-3 flex" onClick={() => setCount(count + PAGE)}>
          {t("agile.costs.show_more")}
        </Button>
      )}
    </section>
  );
}
