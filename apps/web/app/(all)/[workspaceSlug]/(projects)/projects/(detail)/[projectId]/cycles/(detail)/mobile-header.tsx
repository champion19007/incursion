/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { EIssueFilterType, ISSUE_DISPLAY_FILTERS_BY_PAGE } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { ChevronDownIcon } from "@incursion/propel/icons";
import type { IIssueDisplayFilterOptions, IIssueDisplayProperties } from "@incursion/types";
import { EIssueLayoutTypes, EIssuesStoreType } from "@incursion/types";
// components
import { WorkItemsModal } from "@/components/analytics/work-items/modal";
import { PHONE_CHIP, PhoneToolbar } from "@/components/common/phone-toolbar";
import {
  DisplayFiltersSelection,
  FiltersDropdown,
  MobileLayoutSelection,
} from "@/components/issues/issue-layouts/filters";
import { WorkItemFiltersToggle } from "@/components/work-item-filters/filters-toggle";
// hooks
import { useCycle } from "@/hooks/store/use-cycle";
import { useDetailsPanel } from "@/hooks/use-details-panel";
import { useIssues } from "@/hooks/store/use-issues";
import { useProject } from "@/hooks/store/use-project";

export const CycleIssuesMobileHeader = observer(function CycleIssuesMobileHeader() {
  // router
  const { workspaceSlug, projectId, cycleId } = useParams();
  // states
  const [analyticsModal, setAnalyticsModal] = useState(false);
  const panel = useDetailsPanel("cycle");
  const { t } = useTranslation();
  // store hooks
  const { currentProjectDetails } = useProject();
  const { getCycleById } = useCycle();
  const {
    issuesFilter: { issueFilters, updateFilters },
  } = useIssues(EIssuesStoreType.CYCLE);
  // derived values
  const activeLayout = issueFilters?.displayFilters?.layout;
  const cycleDetails = cycleId ? getCycleById(cycleId.toString()) : undefined;

  const handleLayoutChange = useCallback(
    (layout: EIssueLayoutTypes) => {
      if (!workspaceSlug || !projectId || !cycleId) return;
      updateFilters(
        workspaceSlug.toString(),
        projectId.toString(),
        EIssueFilterType.DISPLAY_FILTERS,
        { layout: layout },
        cycleId.toString()
      );
    },
    [workspaceSlug, projectId, cycleId, updateFilters]
  );

  const handleDisplayFilters = useCallback(
    (updatedDisplayFilter: Partial<IIssueDisplayFilterOptions>) => {
      if (!workspaceSlug || !projectId || !cycleId) return;
      updateFilters(
        workspaceSlug.toString(),
        projectId.toString(),
        EIssueFilterType.DISPLAY_FILTERS,
        updatedDisplayFilter,
        cycleId.toString()
      );
    },
    [workspaceSlug, projectId, cycleId, updateFilters]
  );

  const handleDisplayProperties = useCallback(
    (property: Partial<IIssueDisplayProperties>) => {
      if (!workspaceSlug || !projectId || !cycleId) return;
      updateFilters(
        workspaceSlug.toString(),
        projectId.toString(),
        EIssueFilterType.DISPLAY_PROPERTIES,
        property,
        cycleId.toString()
      );
    },
    [workspaceSlug, projectId, cycleId, updateFilters]
  );

  return (
    <>
      <WorkItemsModal
        projectDetails={currentProjectDetails}
        isOpen={analyticsModal}
        onClose={() => setAnalyticsModal(false)}
        cycleDetails={cycleDetails ?? undefined}
      />
      <PhoneToolbar>
        <MobileLayoutSelection
          layouts={[EIssueLayoutTypes.LIST, EIssueLayoutTypes.KANBAN, EIssueLayoutTypes.CALENDAR]}
          onChange={handleLayoutChange}
          activeLayout={activeLayout}
          isMobile
        />
        <span className="contents [&_button]:size-9 [&_button]:shrink-0 [&_button]:rounded-full">
          <WorkItemFiltersToggle entityType={EIssuesStoreType.CYCLE} entityId={cycleId?.toString() ?? ""} />
        </span>
        <FiltersDropdown
          title={t("common.display")}
          placement="bottom-end"
          menuButton={
            <span className={PHONE_CHIP}>
              {t("common.display")}
              <ChevronDownIcon className="size-3.5" />
            </span>
          }
        >
          <DisplayFiltersSelection
            layoutDisplayFiltersOptions={
              activeLayout ? ISSUE_DISPLAY_FILTERS_BY_PAGE.issues.layoutOptions[activeLayout] : undefined
            }
            displayFilters={issueFilters?.displayFilters ?? {}}
            handleDisplayFiltersUpdate={handleDisplayFilters}
            displayProperties={issueFilters?.displayProperties ?? {}}
            handleDisplayPropertiesUpdate={handleDisplayProperties}
            ignoreGroupedFilters={["cycle"]}
            cycleViewDisabled={!currentProjectDetails?.cycle_view}
            moduleViewDisabled={!currentProjectDetails?.module_view}
          />
        </FiltersDropdown>
        <button type="button" onClick={panel.toggle} aria-pressed={panel.isOpen} className={PHONE_CHIP}>
          Details
        </button>
        <button type="button" onClick={() => setAnalyticsModal(true)} className={PHONE_CHIP}>
          {t("common.analytics")}
        </button>
      </PhoneToolbar>
    </>
  );
});
