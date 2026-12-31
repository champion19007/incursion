/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { PROGRESS_STATE_GROUPS_DETAILS } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import type { TWorkItemFilterCondition } from "@incursion/shared-state";
import type { ICycle } from "@incursion/types";
import { LinearProgressIndicator, Loader } from "@incursion/ui";
// assets
// components
import { SimpleEmptyState } from "@/components/empty-state/simple-empty-state-root";

export type ActiveCycleProgressProps = {
  cycle: ICycle | null;
  workspaceSlug: string;
  projectId: string;
  handleFiltersUpdate: (conditions: TWorkItemFilterCondition[]) => void;
};

export const ActiveCycleProgress = observer(function ActiveCycleProgress(props: ActiveCycleProgressProps) {
  const { handleFiltersUpdate, cycle } = props;
  // theme hook
  const { t } = useTranslation();
  // derived values
  const progressIndicatorData = PROGRESS_STATE_GROUPS_DETAILS.map((group, index) => ({
    id: index,
    name: group.title,
    value: cycle && cycle.total_issues > 0 ? (cycle[group.key as keyof ICycle] as number) : 0,
    color: group.color,
  }));
  const groupedIssues: any = cycle
    ? {
        completed: cycle?.completed_issues,
        started: cycle?.started_issues,
        unstarted: cycle?.unstarted_issues,
        backlog: cycle?.backlog_issues,
      }
    : {};

  return cycle && cycle.hasOwnProperty("started_issues") ? (
    <div className="flex min-h-[17rem] min-w-0 flex-col gap-5 p-5">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-13 font-medium text-primary">{t("project_cycles.active_cycle.progress")}</h3>
          {cycle.total_issues > 0 && (
            <span className="text-13 whitespace-nowrap text-tertiary tabular-nums">
              {`${cycle.completed_issues} of ${cycle.total_issues - cycle.cancelled_issues} done`}
            </span>
          )}
        </div>
        {cycle.total_issues > 0 && <LinearProgressIndicator size="lg" data={progressIndicatorData} />}
      </div>

      {cycle.total_issues > 0 ? (
        <div className="flex flex-col gap-0.5">
          {Object.keys(groupedIssues).map(
            (group, index) =>
              groupedIssues[group] > 0 && (
                <button
                  key={group}
                  type="button"
                  className="-mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-13 text-secondary hover:bg-layer-1-hover hover:text-primary"
                  onClick={() => handleFiltersUpdate([{ property: "state_group", operator: "in", value: [group] }])}
                >
                  <span className="flex items-center gap-2 capitalize">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: PROGRESS_STATE_GROUPS_DETAILS[index].color }}
                    />
                    {group}
                  </span>
                  <span className="tabular-nums">{groupedIssues[group]}</span>
                </button>
              )
          )}
          {cycle.cancelled_issues > 0 && (
            <p className="pt-2 text-12 text-tertiary">{`${cycle.cancelled_issues} cancelled ${
              cycle.cancelled_issues > 1 ? "work items are" : "work item is"
            } excluded from this report.`}</p>
          )}
        </div>
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <SimpleEmptyState title={t("active_cycle.empty_state.progress.title")} assetKey="state" />
        </div>
      )}
    </div>
  ) : (
    <Loader className="flex min-h-[17rem] flex-col gap-5 p-5">
      <Loader.Item width="100%" height="100%" />
    </Loader>
  );
});
