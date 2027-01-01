/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import type { TSupportedFilterTypeForUpdate } from "@incursion/constants";
import { CALENDAR_LAYOUTS, EIssueFilterType } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { CheckIcon, ChevronDownIcon } from "@incursion/propel/icons";
import type { IIssueDisplayFilterOptions, TCalendarLayouts, TSupportedFilterForUpdate } from "@incursion/types";
import { CustomMenu } from "@incursion/ui";
import { toolbarButton } from "@/components/common/labelled-control";
import { useCalendarView } from "@/hooks/store/use-calendar-view";
import type { ICycleIssuesFilter } from "@/store/issue/cycle";
import type { IModuleIssuesFilter } from "@/store/issue/module";
import type { IProjectIssuesFilter } from "@/store/issue/project";
import type { IProjectViewIssuesFilter } from "@/store/issue/project-views";

interface ICalendarHeader {
  issuesFilterStore: IProjectIssuesFilter | IModuleIssuesFilter | ICycleIssuesFilter | IProjectViewIssuesFilter;
  updateFilters?: (
    projectId: string,
    filterType: TSupportedFilterTypeForUpdate,
    filters: TSupportedFilterForUpdate
  ) => Promise<void>;
}

/** Month or week, and whether weekends show. */
export const CalendarOptionsDropdown = observer(function CalendarOptionsDropdown(props: ICalendarHeader) {
  const { issuesFilterStore, updateFilters } = props;
  const { t } = useTranslation();
  const { projectId } = useParams();
  const { calendarFilters, updateCalendarPayload } = useCalendarView();

  const calendar = issuesFilterStore.issueFilters?.displayFilters?.calendar;
  const calendarLayout = calendar?.layout ?? "month";
  const showWeekends = calendar?.show_weekends ?? false;

  const update = (change: IIssueDisplayFilterOptions["calendar"]) =>
    updateFilters?.(projectId?.toString(), EIssueFilterType.DISPLAY_FILTERS, { calendar: { ...calendar, ...change } });

  const changeLayout = (layout: TCalendarLayouts) => {
    void update({ layout });
    updateCalendarPayload(layout === "month" ? calendarFilters.activeMonthDate : calendarFilters.activeWeekDate);
  };

  const item = (title: string, isOn: boolean, onClick: () => void) => (
    <CustomMenu.MenuItem key={title} onClick={onClick} className="flex items-center justify-between gap-6">
      {title}
      {isOn && <CheckIcon className="size-3.5" />}
    </CustomMenu.MenuItem>
  );

  return (
    <CustomMenu
      customButton={
        <>
          {t("common.options")}
          <ChevronDownIcon className="size-3" />
        </>
      }
      customButtonClassName={toolbarButton()}
      placement="bottom-end"
      closeOnSelect
    >
      {Object.values(CALENDAR_LAYOUTS).map(({ key, title }) =>
        item(title, calendarLayout === key, () => changeLayout(key))
      )}
      {item(t("common.actions.show_weekends"), showWeekends, () => void update({ show_weekends: !showWeekends }))}
    </CustomMenu>
  );
});
