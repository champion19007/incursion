/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { isEmpty } from "lodash-es";
import { observer } from "mobx-react";
import { SquareUser } from "lucide-react";
// plane types
import { EEstimateSystem } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { MembersPropertyIcon, WorkItemsIcon } from "@plane/propel/icons";
import type { ICycle } from "@plane/types";
// plane ui
import { Avatar, AvatarGroup, TextArea } from "@plane/ui";
// helpers
import { getFileURL } from "@plane/utils";
// hooks
import { useProjectEstimates } from "@/hooks/store/estimates";
import { useMember } from "@/hooks/store/use-member";
import { FieldTile, FieldTileGroup } from "@/components/common/field-tile";
// plane web constants

type Props = {
  projectId: string;
  cycleDetails: ICycle;
};

export const CycleSidebarDetails = observer(function CycleSidebarDetails(props: Props) {
  const { projectId, cycleDetails } = props;
  // hooks
  const { getUserDetails } = useMember();
  const { areEstimateEnabledByProjectId, currentActiveEstimateId, estimateById } = useProjectEstimates();
  const { t } = useTranslation();

  const areEstimateEnabled = projectId && areEstimateEnabledByProjectId(projectId.toString());
  const cycleStatus = cycleDetails?.status?.toLocaleLowerCase();
  const isCompleted = cycleStatus === "completed";

  const issueCount =
    isCompleted && !isEmpty(cycleDetails?.progress_snapshot)
      ? cycleDetails?.progress_snapshot?.total_issues === 0
        ? `0 ${t("common.work_item")}`
        : `${cycleDetails?.progress_snapshot?.completed_issues}/${cycleDetails?.progress_snapshot?.total_issues}`
      : cycleDetails?.total_issues === 0
        ? `0 ${t("common.work_item")}`
        : `${cycleDetails?.completed_issues}/${cycleDetails?.total_issues}`;
  const estimateType = areEstimateEnabled && currentActiveEstimateId && estimateById(currentActiveEstimateId);
  const cycleOwnerDetails = cycleDetails ? getUserDetails(cycleDetails.owned_by_id) : undefined;

  const isEstimatePointValid = isEmpty(cycleDetails?.progress_snapshot || {})
    ? Boolean(estimateType && estimateType?.type == EEstimateSystem.POINTS)
    : !isEmpty(cycleDetails?.progress_snapshot?.estimate_distribution || {});

  const issueEstimatePointCount =
    isCompleted && !isEmpty(cycleDetails?.progress_snapshot)
      ? cycleDetails?.progress_snapshot.total_issues === 0
        ? `0 ${t("common.work_item")}`
        : `${cycleDetails?.progress_snapshot.completed_estimate_points}/${cycleDetails?.progress_snapshot.total_estimate_points}`
      : cycleDetails?.total_issues === 0
        ? `0 ${t("common.work_item")}`
        : `${cycleDetails?.completed_estimate_points}/${cycleDetails?.total_estimate_points}`;
  return (
    <div className="flex w-full flex-col gap-5">
      {cycleDetails?.description && (
        <TextArea
          className="ring-none !m-0 max-h-max w-full resize-none !border-0 bg-transparent !p-0 text-13 leading-5 text-secondary outline-none"
          value={cycleDetails.description}
          disabled
        />
      )}

      {/* Stacked tiles, the same as the work item page's properties (Shortcut's field tiles). */}
      <FieldTileGroup className="pt-2.5 pb-6">
        <FieldTile label={t("lead")} icon={<SquareUser className="size-4" />}>
          <span className="flex items-center gap-2">
            <Avatar name={cycleOwnerDetails?.display_name} src={getFileURL(cycleOwnerDetails?.avatar_url ?? "")} />
            {cycleOwnerDetails?.display_name}
          </span>
        </FieldTile>
        <FieldTile label={t("members")} icon={<MembersPropertyIcon className="size-4" />}>
          {cycleDetails?.assignee_ids && cycleDetails.assignee_ids.length > 0 ? (
            <AvatarGroup showTooltip>
              {cycleDetails.assignee_ids.map((member) => {
                const memberDetails = getUserDetails(member);
                return (
                  <Avatar
                    key={memberDetails?.id}
                    name={memberDetails?.display_name ?? ""}
                    src={getFileURL(memberDetails?.avatar_url ?? "")}
                    showTooltip={false}
                  />
                );
              })}
            </AvatarGroup>
          ) : (
            <span className="font-normal text-tertiary">{t("no_assignee")}</span>
          )}
        </FieldTile>
        <FieldTile label={t("work_items")} icon={<WorkItemsIcon className="size-4" />}>
          {issueCount}
        </FieldTile>
        {/* Only when the project estimates in points. */}
        {isEstimatePointValid && !isCompleted && (
          <FieldTile label={t("points")} icon={<WorkItemsIcon className="size-4" />}>
            {issueEstimatePointCount}
          </FieldTile>
        )}
      </FieldTileGroup>
    </div>
  );
});
