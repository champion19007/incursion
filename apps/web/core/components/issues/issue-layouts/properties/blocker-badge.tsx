/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR, { mutate } from "swr";
import { Ban } from "lucide-react";
import { Tooltip } from "@incursion/propel/tooltip";
import type { TIssue } from "@incursion/types";
import { isEdgeBackend, onEdgeEvent } from "@/edge";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { IssueRelationService } from "@/services/issue";
import { openBlockers } from "./card-signals";

const relationService = new IssueRelationService();
const SHOWN_BLOCKERS = 3;

/**
 * One change listener per project, shared by all its cards: a new or removed relation, or a
 * blocker that moved state, reloads the project's blockers once (not once per card).
 */
const listeners = new Map<string, { cards: number; stop: () => void }>();
const watchBlockers = (key: readonly [string, string, string]) => {
  const id = key.join(":");
  let listener = listeners.get(id);
  if (!listener) {
    const stop = onEdgeEvent((_slug, event) => {
      if (event.type === "change" && event.entities.some((e) => e === "work_item_relation" || e === "work_item"))
        void mutate(key);
    });
    listener = { cards: 0, stop };
    listeners.set(id, listener);
  }
  listener.cards += 1;
  return () => {
    if (!listener || (listener.cards -= 1) > 0) return;
    listener.stop();
    listeners.delete(id);
  };
};

/** "Blocked" and "blocks N" badges for a board or list card. */
export const WorkItemBlockerBadges = observer(function WorkItemBlockerBadges({ issue }: { issue: TIssue }) {
  const { workspaceSlug } = useParams();
  const { getProjectIdentifierById } = useProject();
  const { getStateById } = useProjectState();
  // All of a project's blockers in one read, shared by every card (same SWR key), answered from the
  // synced copy on edge. A server backend would need relations in the list payload: edge-only.
  const slug = workspaceSlug?.toString();
  const key =
    isEdgeBackend && slug && issue.project_id && !issue.tempId
      ? (["project-blockers", slug, issue.project_id] as const)
      : null;
  const { data: blockers } = useSWR(key, ([, s, projectId]) => relationService.listProjectBlockers(s, projectId), {
    revalidateOnFocus: false,
  });
  const keyId = key?.join(":");
  useEffect(() => (key ? watchBlockers(key) : undefined), [keyId]); // eslint-disable-line react-hooks/exhaustive-deps -- keyId stands for key

  const data = blockers?.[issue.id];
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
