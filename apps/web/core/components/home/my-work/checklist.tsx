/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import useSWR from "swr";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Checkbox } from "@plane/ui";
import { edgeContext, isEdgeBackend } from "@/edge";
import { checklistService } from "@/services/checklist.service";
import { openChecklistItems, type TOpenChecklistItem } from "./checklist-query";
import { Panel, PanelEmpty, PanelLoader, useRefreshOnEdgeChange, WorkItemLink } from "./shared";

type TProps = { workspaceSlug: string; userId: string };

/** Unchecked checklist items on the person's work items; ticking one marks it done. */
export const MyChecklistPanel = observer(function MyChecklistPanel({ workspaceSlug, userId }: TProps) {
  // Checklists exist only on the edge backend, read from the synced copy.
  const { data, isLoading, mutate } = useSWR(
    isEdgeBackend ? ["HOME_MY_CHECKLIST", workspaceSlug, userId] : null,
    async () => openChecklistItems(await edgeContext.copy(workspaceSlug), userId)
  );
  useRefreshOnEdgeChange(mutate, ["checklist_item", "work_item"]);

  const tick = async (item: TOpenChecklistItem) => {
    // The item leaves the list at once; a refusal brings it back.
    void mutate((current) => current?.filter((other) => other.id !== item.id), { revalidate: false });
    try {
      await checklistService.update(workspaceSlug, item.project_id, item.work_item_id, item.id, { done: true });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not tick that item", message: "Please try again." });
    }
    void mutate();
  };

  return (
    <Panel title="My checklist items" count={data?.length}>
      {isLoading && <PanelLoader />}
      {!isLoading && !data?.length && (
        <PanelEmpty>No open checklist items. Add them to any work item you own.</PanelEmpty>
      )}
      <ul className="flex flex-col gap-0.5">
        {data?.map((item) => (
          <li key={item.id} className="flex items-start gap-2.5 rounded-[10px] px-2.5 py-2 hover:bg-surface-1/80">
            <Checkbox
              checked={false}
              onChange={() => void tick(item)}
              aria-label={`Mark "${item.text}" done`}
              containerClassName="mt-0.5 flex-shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-13 break-words text-primary">{item.text}</p>
              <WorkItemLink
                workspaceSlug={workspaceSlug}
                projectId={item.project_id}
                issueId={item.work_item_id}
                sequenceId={item.sequence_id}
                className="mt-0.5 flex min-w-0 items-center gap-1.5 text-12 text-tertiary hover:text-secondary"
              >
                <span className="flex-shrink-0 rounded-full bg-layer-1 px-1.5 py-0.5 font-code text-[11px] font-medium text-secondary">
                  {item.project_identifier}-{item.sequence_id}
                </span>
                <span className="truncate">{item.item_name}</span>
              </WorkItemLink>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
});
