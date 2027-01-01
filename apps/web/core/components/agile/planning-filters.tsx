// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { Popover } from "@incursion/propel/popover";
import { CustomSelect, ToggleSwitch } from "@incursion/ui";
import { ToolbarSearch } from "@/components/common/labelled-control";
import type { AgileConfiguration, AgileFilters } from "@/services/agile.service";
import { useAgileLabels } from "./labels";

const FILTERS = ["kind", "issue_type", "state", "severity", "lane"] as const;
type TFilter = (typeof FILTERS)[number];

/** The search box and the Filters button above the backlog, the sprints and the board. */
export function PlanningFilters({
  config,
  value,
  onChange,
}: {
  config: AgileConfiguration;
  value: AgileFilters;
  onChange: (value: AgileFilters) => void;
}) {
  const { t } = useTranslation();
  const { kinds, severities } = useAgileLabels();
  const [search, setSearch] = useState(value.search ?? "");
  // "Clear filters" empties the box too.
  // oxlint-disable-next-line react/set-state-in-effect -- follows a change from outside
  useEffect(() => setSearch(value.search ?? ""), [value.search]);
  // Asks once the typing pauses.
  useEffect(() => {
    if (search === (value.search ?? "")) return;
    const timer = setTimeout(() => onChange({ ...value, search: search || undefined, page: 1 }), 250);
    return () => clearTimeout(timer);
  }, [search, value, onChange]);

  const named = (record: Record<string, string>) => Object.entries(record).map(([id, name]) => ({ id, name }));
  const choices: Record<TFilter, { label: string; all: string; options: { id: string; name: string }[] }> = {
    kind: {
      label: t("agile.workbench.classification"),
      all: t("agile.workbench.all_classifications"),
      options: named(kinds),
    },
    issue_type: {
      label: t("agile.workbench.issue_type"),
      all: t("agile.workbench.all_issue_types"),
      options: config.issue_types,
    },
    state: { label: t("agile.workbench.state"), all: t("agile.workbench.all_states"), options: config.states },
    severity: {
      label: t("agile.workbench.severity"),
      all: t("agile.workbench.all_severities"),
      options: [...named(severities), ...config.severities],
    },
    lane: {
      label: t("agile.workbench.swimlane"),
      all: t("agile.workbench.all_swimlanes"),
      options: config.lanes.length
        ? [{ id: "_unassigned", name: t("agile.workbench.unassigned") }, ...config.lanes]
        : [],
    },
  };
  const active = FILTERS.filter((key) => value[key]).length + (value.blocked ? 1 : 0);

  return (
    <>
      <ToolbarSearch value={search} onChange={setSearch} placeholder={t("agile.workbench.search_placeholder")} />
      <Popover>
        <Popover.Button
          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-13 font-medium text-primary hover:bg-layer-transparent-hover ${active ? "border-accent-strong" : "border-subtle"}`}
        >
          <SlidersHorizontal className="size-3.5 text-secondary" aria-hidden />
          {t("agile.workbench.filters")}
          {active > 0 && <span className="text-12 text-secondary tabular-nums">{active}</span>}
        </Popover.Button>
        <Popover.Panel
          side="bottom"
          align="start"
          positionerClassName="z-20"
          className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-lg border border-subtle bg-surface-1 p-3 shadow-raised-200 outline-none"
        >
          {FILTERS.filter((key) => choices[key].options.length > 0).map((key) => {
            const { label, all, options } = choices[key];
            return (
              <div key={key} className="flex min-h-9 items-center justify-between gap-3 text-13 text-secondary">
                <span className="shrink-0">{label}</span>
                <CustomSelect
                  value={value[key] ?? ""}
                  label={
                    <span className="truncate">{options.find((option) => option.id === value[key])?.name ?? all}</span>
                  }
                  onChange={(next: string) => onChange({ ...value, [key]: next || undefined, page: 1 })}
                  buttonClassName="w-44 rounded-md border border-subtle px-2 py-1.5 text-13 text-primary"
                  maxHeight="lg"
                >
                  <CustomSelect.Option value="">{all}</CustomSelect.Option>
                  {options.map((option) => (
                    <CustomSelect.Option key={option.id} value={option.id}>
                      {option.name}
                    </CustomSelect.Option>
                  ))}
                </CustomSelect>
              </div>
            );
          })}
          <div className="flex min-h-9 items-center justify-between gap-3 text-13 text-secondary">
            {t("agile.workbench.blocked_only")}
            <ToggleSwitch
              value={value.blocked === true}
              label={t("agile.workbench.blocked_only")}
              onChange={(blocked) => onChange({ ...value, blocked: blocked || undefined, page: 1 })}
            />
          </div>
          {active > 0 && (
            <Button
              variant="ghost"
              size="lg"
              className="self-end"
              onClick={() => onChange({ search: value.search, page: 1 })}
            >
              {t("agile.workbench.clear_filters")}
            </Button>
          )}
        </Popover.Panel>
      </Popover>
    </>
  );
}
