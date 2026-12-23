/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// icons
import { ListFilter } from "lucide-react";
// components
import { ToolbarSearch } from "@/components/common/labelled-control";
import { PHONE_CHIP, PhoneToolbar } from "@/components/common/phone-toolbar";
import { FiltersDropdown } from "@/components/issues/issue-layouts/filters";
import { ViewFiltersSelection } from "@/components/views/filters/filter-selection";
import { ViewOrderByDropdown } from "@/components/views/filters/order-by";
// hooks
import { useMember } from "@/hooks/store/use-member";
import { useProjectView } from "@/hooks/store/use-project-view";

export const ViewMobileHeader = observer(function ViewMobileHeader() {
  // store hooks
  const { filters, updateFilters } = useProjectView();
  const {
    project: { projectMemberIds },
  } = useMember();

  return (
    <PhoneToolbar>
      <ToolbarSearch
        value={filters?.searchQuery ?? ""}
        onChange={(value) => updateFilters("searchQuery", value)}
        placeholder="Search views..."
      />
      <ViewOrderByDropdown
        sortBy={filters.sortBy}
        sortKey={filters.sortKey}
        onChange={(val) => {
          if (val.key) updateFilters("sortKey", val.key);
          if (val.order) updateFilters("sortBy", val.order);
        }}
        isMobile
      />
      <FiltersDropdown
        icon={<ListFilter className="h-3 w-3" />}
        title="Filters"
        placement="bottom-end"
        isFiltersApplied={false}
        menuButton={
          <span className={PHONE_CHIP}>
            <ListFilter className="size-3.5" />
            Filters
          </span>
        }
      >
        <ViewFiltersSelection
          filters={filters}
          handleFiltersUpdate={updateFilters}
          memberIds={projectMemberIds ?? undefined}
        />
      </FiltersDropdown>
    </PhoneToolbar>
  );
});
