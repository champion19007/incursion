/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback } from "react";
import { observer } from "mobx-react";
import { ListFilter } from "lucide-react";
// plane imports
import { useTranslation } from "@plane/i18n";
import type { TCycleFilters } from "@plane/types";
import { cn, calculateTotalFilters } from "@plane/utils";
// components
import { LabelledControl, ToolbarSearch } from "@/components/common/labelled-control";
import { PHONE_CHIP } from "@/components/common/phone-toolbar";
import { useIsPhone } from "@/hooks/use-is-phone";
import { FiltersDropdown } from "@/components/issues/issue-layouts/filters";
// hooks
import { useCycleFilter } from "@/hooks/store/use-cycle-filter";
// local imports
import { CycleFiltersSelection } from "./dropdowns";

type Props = {
  projectId: string;
};

export const CyclesViewHeader = observer(function CyclesViewHeader(props: Props) {
  const { projectId } = props;
  // hooks
  const { currentProjectFilters, searchQuery, updateFilters, updateSearchQuery } = useCycleFilter();
  const { t } = useTranslation();
  const isPhone = useIsPhone();
  const handleFilters = useCallback(
    (key: keyof TCycleFilters, value: string | string[]) => {
      if (!projectId) return;
      const newValues = currentProjectFilters?.[key] ?? [];

      if (Array.isArray(value))
        value.forEach((val) => {
          if (!newValues.includes(val)) newValues.push(val);
          else newValues.splice(newValues.indexOf(val), 1);
        });
      else {
        if (currentProjectFilters?.[key]?.includes(value)) newValues.splice(newValues.indexOf(value), 1);
        else newValues.push(value);
      }

      updateFilters(projectId, { [key]: newValues });
    },
    [currentProjectFilters, projectId, updateFilters]
  );

  const isFiltersApplied = calculateTotalFilters(currentProjectFilters ?? {}) !== 0;

  // Same labelled toolbar as the modules page: search is always open.
  return (
    <div className="flex items-end gap-3 max-md:shrink-0 max-md:gap-2">
      <LabelledControl label="Filter">
        <ToolbarSearch value={searchQuery} onChange={updateSearchQuery} placeholder="Search cycles..." />
      </LabelledControl>
      <LabelledControl label="Narrow by">
        <FiltersDropdown
          icon={<ListFilter className="h-3 w-3" />}
          title={t("common.filters")}
          placement="bottom-end"
          isFiltersApplied={isFiltersApplied}
          menuButton={
            isPhone && (
              <span className={cn(PHONE_CHIP, { "border-accent-strong text-primary": isFiltersApplied })}>
                <ListFilter className="size-3.5" />
                {t("common.filters")}
              </span>
            )
          }
        >
          <CycleFiltersSelection filters={currentProjectFilters ?? {}} handleFiltersUpdate={handleFilters} />
        </FiltersDropdown>
      </LabelledControl>
    </div>
  );
});
