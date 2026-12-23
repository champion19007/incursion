/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useCallback } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { ListFilter } from "lucide-react";
// plane helpers
import { MODULE_VIEW_LAYOUTS } from "@plane/constants";
// types
import { useTranslation } from "@plane/i18n";
import { Tooltip } from "@plane/propel/tooltip";
import type { TModuleFilters } from "@plane/types";
// ui
import { cn, calculateTotalFilters } from "@plane/utils";
// plane utils
// components
import { FiltersDropdown } from "@/components/issues/issue-layouts/filters";
import { ModuleFiltersSelection, ModuleOrderByDropdown } from "@/components/modules/dropdowns";
// constants
// helpers
// hooks
import { useMember } from "@/hooks/store/use-member";
import { useModuleFilter } from "@/hooks/store/use-module-filter";
import { usePlatformOS } from "@/hooks/use-platform-os";
import { LabelledControl, ToolbarSearch } from "@/components/common/labelled-control";
import { PHONE_CHIP } from "@/components/common/phone-toolbar";
import { useIsPhone } from "@/hooks/use-is-phone";
import { ModuleLayoutIcon } from "./module-layout-icon";
// i18n

export const ModuleViewHeader = observer(function ModuleViewHeader() {
  // router
  const { projectId } = useParams();
  // hooks
  const { isMobile } = usePlatformOS();
  // store hooks
  const {
    workspace: { workspaceMemberIds },
  } = useMember();
  const {
    currentProjectDisplayFilters: displayFilters,
    currentProjectFilters: filters,
    searchQuery,
    updateDisplayFilters,
    updateFilters,
    updateSearchQuery,
  } = useModuleFilter();
  const { t } = useTranslation();
  const isPhone = useIsPhone();

  // states
  const handleFilters = useCallback(
    (key: keyof TModuleFilters, value: string | string[]) => {
      if (!projectId) return;
      const newValues = filters?.[key] ?? [];

      if (Array.isArray(value))
        value.forEach((val) => {
          if (!newValues.includes(val)) newValues.push(val);
          else newValues.splice(newValues.indexOf(val), 1);
        });
      else {
        if (filters?.[key]?.includes(value)) newValues.splice(newValues.indexOf(value), 1);
        else newValues.push(value);
      }

      updateFilters(projectId.toString(), { [key]: newValues });
    },
    [filters, projectId, updateFilters]
  );

  const isFiltersApplied = calculateTotalFilters(filters ?? {}) !== 0 || displayFilters?.favorites;

  // Toolbar: search is always open; each control is a labelled group for screen readers.
  return (
    <div className="flex items-end gap-3 max-md:shrink-0 max-md:gap-2">
      <LabelledControl label="Filter">
        <ToolbarSearch value={searchQuery} onChange={updateSearchQuery} placeholder="Search modules..." />
      </LabelledControl>
      <LabelledControl label="Sort">
        <ModuleOrderByDropdown
          value={displayFilters?.order_by}
          onChange={(val) => {
            if (!projectId || val === displayFilters?.order_by) return;
            updateDisplayFilters(projectId.toString(), {
              order_by: val,
            });
          }}
        />
      </LabelledControl>
      <LabelledControl label="Narrow by">
        <FiltersDropdown
          icon={<ListFilter className="h-3 w-3" />}
          title="Filters"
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
          <ModuleFiltersSelection
            displayFilters={displayFilters ?? {}}
            filters={filters ?? {}}
            handleDisplayFiltersUpdate={(val) => {
              if (!projectId) return;
              updateDisplayFilters(projectId.toString(), val);
            }}
            handleFiltersUpdate={handleFilters}
            memberIds={workspaceMemberIds ?? undefined}
          />
        </FiltersDropdown>
      </LabelledControl>
      <LabelledControl label="View" className="hidden md:flex">
        <div className="flex h-[30px] items-center gap-1 rounded-md bg-layer-3 p-1">
          {MODULE_VIEW_LAYOUTS.map((layout) => (
            <Tooltip key={layout.key} tooltipContent={t(layout.i18n_title)} isMobile={isMobile}>
              <button
                type="button"
                className={cn(
                  "group grid h-5.5 w-7 place-items-center overflow-hidden rounded-sm transition-all hover:bg-layer-transparent-hover",
                  {
                    "bg-layer-transparent-active hover:bg-layer-transparent-active":
                      displayFilters?.layout === layout.key,
                  }
                )}
                onClick={() => {
                  if (!projectId) return;
                  updateDisplayFilters(projectId.toString(), { layout: layout.key });
                }}
              >
                <ModuleLayoutIcon layoutType={layout.key} />
              </button>
            </Tooltip>
          ))}
        </div>
      </LabelledControl>
    </div>
  );
});
