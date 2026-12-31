// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { ReactElement, ReactNode } from "react";
import { observer } from "mobx-react";
import { ArrowUpDown, CircleCheck, FileText, SignalHigh } from "lucide-react";
import { EEstimateSystem, ISSUE_ORDER_BY_OPTIONS } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { Tooltip } from "@incursion/propel/tooltip";
import type { TIssue, TIssueOrderByOptions } from "@incursion/types";
import { HoverCardRows, HoverCardTitle } from "@/components/common/hover-card";
import { useProjectEstimates } from "@/hooks/store/estimates/use-project-estimate";
import { useProjectState } from "@/hooks/store/use-project-state";
import { groupTotals, pointsOf } from "./group-totals";

type TGroupProps = {
  count: number;
  issueIds: string[];
  issuesMap: Record<string, TIssue | undefined>;
};

/** Points (from each project's points estimate) and done items, over the items loaded so far. */
function useGroupTotals({ issueIds, issuesMap }: TGroupProps) {
  const { getStateById } = useProjectState();
  const { currentActiveEstimateIdByProjectId, estimateById } = useProjectEstimates();
  return groupTotals(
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
}

/** The numbers on a list group or kanban column: work items, then points and done items when there are any. */
export const GroupTotalsRow = observer(function GroupTotalsRow(props: TGroupProps) {
  const totals = useGroupTotals(props);
  return (
    <span className="flex flex-shrink-0 items-center gap-2.5 text-12 font-medium text-tertiary">
      <span className="flex items-center gap-1">
        <FileText className="size-3.5" />
        {props.count}
      </span>
      {totals.points > 0 && (
        <span className="flex items-center gap-1">
          <SignalHigh className="size-3.5" />
          {totals.points}
        </span>
      )}
      {totals.done > 0 && (
        <span className="flex items-center gap-1">
          <CircleCheck className="size-3.5" />
          {totals.done}
        </span>
      )}
    </span>
  );
});

/** A column's hover card: the column's name, what each number is, and its sort order. */
export const GroupSummaryCard = observer(function GroupSummaryCard(
  props: TGroupProps & { title: string; icon?: ReactNode; orderBy?: TIssueOrderByOptions; children: ReactElement }
) {
  const { t } = useTranslation();
  const totals = useGroupTotals(props);
  const order = ISSUE_ORDER_BY_OPTIONS.find((option) => option.key === props.orderBy);
  const icon = "size-3.5";
  return (
    <Tooltip
      variant="card"
      position="top-start"
      tooltipContent={
        <span className="flex w-60 flex-col">
          <HoverCardTitle icon={props.icon}>{props.title}</HoverCardTitle>
          <HoverCardRows
            rows={[
              { icon: <FileText className={icon} />, label: "Total work items", value: props.count },
              { icon: <SignalHigh className={icon} />, label: "Points", value: totals.points },
              { icon: <CircleCheck className={icon} />, label: "Done", value: totals.done },
              ...(order
                ? [{ icon: <ArrowUpDown className={icon} />, label: "Sort order", value: t(order.titleTranslationKey) }]
                : []),
            ]}
          />
        </span>
      }
    >
      {props.children}
    </Tooltip>
  );
});
