// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { CircleCheck, FileText, SignalHigh } from "lucide-react";
import { EEstimateSystem, ISSUE_ORDER_BY_OPTIONS } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Tooltip } from "@plane/propel/tooltip";
import type { TIssue, TIssueOrderByOptions } from "@plane/types";
import { useProjectEstimates } from "@/hooks/store/estimates/use-project-estimate";
import { useProjectState } from "@/hooks/store/use-project-state";
import { groupTotals, pointsOf } from "./group-totals";

/**
 * Shortcut's numbers on a list group or kanban column: work items, points (from each project's
 * points estimate) and done items. Points and done count the items loaded so far.
 */
export const GroupTotalsRow = observer(function GroupTotalsRow({
  count,
  issueIds,
  issuesMap,
  title,
  orderBy,
}: {
  /** The column's name, for its hover card. */
  title?: string;
  orderBy?: TIssueOrderByOptions;
  count: number;
  issueIds: string[];
  issuesMap: Record<string, TIssue | undefined>;
}) {
  const { t } = useTranslation();
  const { getStateById } = useProjectState();
  const { currentActiveEstimateIdByProjectId, estimateById } = useProjectEstimates();
  const totals = groupTotals(
    issueIds.flatMap((id) => {
      const issue = issuesMap[id];
      if (!issue) return [];
      const estimateId = issue.project_id ? currentActiveEstimateIdByProjectId(issue.project_id) : undefined;
      const estimate = estimateId ? estimateById(estimateId) : undefined;
      const value =
        estimate?.type === EEstimateSystem.POINTS && issue.estimate_point
          ? estimate.estimatePointById(issue.estimate_point)?.value
          : undefined;
      return [{ done: getStateById(issue.state_id)?.group === "completed", points: pointsOf(value) }];
    })
  );
  const order = ISSUE_ORDER_BY_OPTIONS.find((option) => option.key === orderBy);
  // Shortcut's column hover card: what each number is, and how the column is sorted.
  const rows: [string, string | number][] = [
    ["Work items", count],
    ["Points", totals.points],
    ["Done", totals.done],
    ...(order ? [["Sort order", t(order.titleTranslationKey)] as [string, string]] : []),
  ];
  return (
    <Tooltip
      tooltipHeading={title}
      tooltipContent={
        <span className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1">
          {rows.map(([label, value]) => (
            <span key={label} className="contents">
              <span className="text-tertiary">{label}</span>
              <span className="text-right font-medium text-primary">{value}</span>
            </span>
          ))}
        </span>
      }
    >
      <span className="flex flex-shrink-0 items-center gap-2.5 text-12 font-medium text-tertiary">
        <span className="flex items-center gap-1">
          <FileText className="size-3.5" />
          {count}
        </span>
        <span className="flex items-center gap-1">
          <SignalHigh className="size-3.5" />
          {totals.points}
        </span>
        <span className="flex items-center gap-1">
          <CircleCheck className="size-3.5" />
          {totals.done}
        </span>
      </span>
    </Tooltip>
  );
});
