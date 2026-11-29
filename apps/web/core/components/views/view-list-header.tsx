/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// icons
import { ListFilter } from "lucide-react";
// hooks
import { LabelledControl, ToolbarSearch } from "@/components/common/labelled-control";
import { useMember } from "@/hooks/store/use-member";
import { useProjectView } from "@/hooks/store/use-project-view";
import { FiltersDropdown } from "../issues/issue-layouts/filters";
import { ViewFiltersSelection } from "./filters/filter-selection";
import { ViewOrderByDropdown } from "./filters/order-by";

export const ViewListHeader = observer(function ViewListHeader() {
  // store hooks
  const { filters, updateFilters } = useProjectView();
  const {
    project: { projectMemberIds },
  } = useMember();

  // Shortcut-style labelled toolbar, the same as Modules and Cycles.
  return (
    <div className="flex items-end gap-3">
      <LabelledControl label="Filter">
        <ToolbarSearch
          value={filters?.searchQuery ?? ""}
          onChange={(value) => updateFilters("searchQuery", value)}
          placeholder="Search views..."
        />
      </LabelledControl>
      <LabelledControl label="Sort" className="hidden md:flex">
        <ViewOrderByDropdown
          sortBy={filters.sortBy}
          sortKey={filters.sortKey}
          onChange={(val) => {
            if (val.key) updateFilters("sortKey", val.key);
            if (val.order) updateFilters("sortBy", val.order);
          }}
        />
      </LabelledControl>
      <LabelledControl label="Narrow by" className="hidden md:flex">
        <FiltersDropdown
          icon={<ListFilter className="h-3 w-3" />}
          title="Filters"
          placement="bottom-end"
          isFiltersApplied={false}
        >
          <ViewFiltersSelection
            filters={filters}
            handleFiltersUpdate={updateFilters}
            memberIds={projectMemberIds ?? undefined}
          />
        </FiltersDropdown>
      </LabelledControl>
    </div>
  );
});
