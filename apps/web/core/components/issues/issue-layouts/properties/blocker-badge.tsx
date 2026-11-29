/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { Ban } from "lucide-react";
import { Tooltip } from "@plane/propel/tooltip";
import type { TIssue } from "@plane/types";
import { isEdgeBackend, onEdgeEvent } from "@/edge";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { IssueRelationService } from "@/services/issue";
import { openBlockers } from "./card-signals";

const relationService = new IssueRelationService();
const SHOWN_BLOCKERS = 3;

/** "Blocked" and "blocks N" badges for a board or list card. */
export const WorkItemBlockerBadges = observer(function WorkItemBlockerBadges({ issue }: { issue: TIssue }) {
  const { workspaceSlug } = useParams();
  const { getProjectIdentifierById } = useProject();
  const { getStateById } = useProjectState();
  // ponytail: one relation read per visible card, answered from the synced copy on edge. A server
  // backend would need relations in the list payload, so the badges are edge-only.
  const { data, mutate } = useSWR(
    isEdgeBackend && workspaceSlug && issue.project_id && !issue.tempId ? ["card-relations", issue.id] : null,
    () => relationService.listIssueRelations(workspaceSlug!.toString(), issue.project_id!, issue.id),
    { revalidateOnFocus: false }
  );

  // A new or removed relation, or a blocker that moved state, changes the badges.
  useEffect(
    () =>
      onEdgeEvent((_slug, event) => {
        if (event.type === "change" && event.entities.some((e) => e === "work_item_relation" || e === "work_item"))
          void mutate();
      }),
    [mutate]
  );

  const ownGroup = getStateById(issue.state_id)?.group ?? issue.state__group;
  if (!data || ownGroup === "completed" || ownGroup === "cancelled") return null;

  const stateOf = (item: TIssue) => getStateById(item.state_id);
  const { blockedBy, blocks } = openBlockers(data, (item) => stateOf(item)?.group ?? item.state__group);
  const label = (item: TIssue) =>
    `${getProjectIdentifierById(item.project_id) ?? ""}-${item.sequence_id} ${item.name} — ${
      stateOf(item)?.name ?? item.state__group ?? "No state"
    }`;

  return (
    <>
      {blockedBy.length > 0 && (
        <Tooltip
          tooltipHeading={`Blocked by ${blockedBy.length} open work item${blockedBy.length === 1 ? "" : "s"}`}
          tooltipContent={
            <span className="flex flex-col gap-0.5">
              {blockedBy.slice(0, SHOWN_BLOCKERS).map((item) => (
                <span key={item.id} className="max-w-64 truncate">
                  {label(item)}
                </span>
              ))}
              {blockedBy.length > SHOWN_BLOCKERS && (
                <span className="text-tertiary">and {blockedBy.length - SHOWN_BLOCKERS} more</span>
              )}
            </span>
          }
        >
          <span
            // oxlint-disable-next-line jsx_a11y/no-noninteractive-tabindex -- focus shows the tooltip
            tabIndex={0}
            aria-label={`Blocked by ${blockedBy.length}`}
            className="flex h-5 flex-shrink-0 items-center gap-1 rounded-sm border-[0.5px] border-subtle px-1.5 text-caption-sm-regular text-danger-primary"
          >
            <Ban className="size-3" strokeWidth={2} />
            {blockedBy.length}
          </span>
        </Tooltip>
      )}
      {blocks > 0 && (
        <span className="flex h-5 flex-shrink-0 items-center rounded-sm border-[0.5px] border-subtle px-1.5 text-caption-sm-regular text-tertiary">
          blocks {blocks}
        </span>
      )}
    </>
  );
});
