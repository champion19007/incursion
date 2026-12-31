/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { DueDatePropertyIcon, StartDatePropertyIcon } from "@incursion/propel/icons";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { TBulkOperationsPayload } from "@incursion/types";
import { cn, renderFormattedPayloadDate } from "@incursion/utils";
import { CycleDropdown } from "@/components/dropdowns/cycle";
import { DateDropdown } from "@/components/dropdowns/date";
import { EstimateDropdown } from "@/components/dropdowns/estimate";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { ModuleDropdown } from "@/components/dropdowns/module/dropdown";
import { PriorityDropdown } from "@/components/dropdowns/priority";
import { StateDropdown } from "@/components/dropdowns/state/dropdown";
import { IssuePropertyLabels } from "@/components/issues/issue-layouts/properties/labels";
import { useIssues } from "@/hooks/store/use-issues";
import { useMultipleSelectStore } from "@/hooks/store/use-multiple-select-store";
import { useIssueStoreType } from "@/hooks/use-issue-layout-store";
import type { TSelectionHelper } from "@/hooks/use-multiple-select";

type Props = {
  className?: string;
  selectionHelpers: TSelectionHelper;
};

/**
 * Changes the selected work items at once. Each control applies straight away; assignees, labels
 * and modules are added to what each item has, the rest replace it.
 */
export const BulkEditBar = observer(function BulkEditBar(props: Props) {
  const { className, selectionHelpers } = props;
  const [saving, setSaving] = useState(false);
  const { workspaceSlug, projectId } = useParams();
  const storeType = useIssueStoreType();
  const { issues } = useIssues(storeType);
  const { selectedEntityIds } = useMultipleSelectStore();
  const project = projectId?.toString() ?? "";
  const count = selectedEntityIds.length;

  const apply = async (properties: TBulkOperationsPayload["properties"]) => {
    if (!workspaceSlug || !project || count === 0) return;
    setSaving(true);
    try {
      await issues.bulkUpdateProperties(workspaceSlug.toString(), project, {
        issue_ids: selectedEntityIds,
        properties,
      });
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Updated", message: `${count} work items changed.` });
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not change the work items",
        message: (error as { error?: string; detail?: string } | undefined)?.error ?? "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };
  const disabled = saving || count === 0;

  return (
    <div className={cn("sticky bottom-0 left-0 z-[2] px-3.5 pb-3", className)}>
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-subtle bg-surface-1 px-3.5 py-2.5 shadow-raised-200">
        <span className="text-13 font-medium">{count} selected</span>
        <button
          type="button"
          onClick={selectionHelpers.handleClearSelection}
          className="text-13 text-secondary hover:text-primary"
        >
          Clear
        </button>
        <span className="mx-1 h-5 border-l border-subtle" />
        <StateDropdown
          value={undefined}
          projectId={project}
          onChange={(stateId) => void apply({ state_id: stateId })}
          buttonVariant="border-with-text"
          disabled={disabled}
        />
        <PriorityDropdown
          value={undefined}
          onChange={(priority) => void apply({ priority })}
          buttonVariant="border-with-text"
          disabled={disabled}
        />
        <MemberDropdown
          projectId={project}
          value={[]}
          multiple
          onChange={(assigneeIds) => void apply({ assignee_ids: assigneeIds })}
          buttonVariant="border-with-text"
          placeholder="Add assignee"
          disabled={disabled}
        />
        <IssuePropertyLabels
          projectId={project}
          value={[]}
          onChange={(labelIds) => void apply({ label_ids: labelIds })}
          placeholderText="Add label"
          disabled={disabled}
        />
        <DateDropdown
          value={null}
          onChange={(date) => void apply({ start_date: date ? renderFormattedPayloadDate(date) : null })}
          placeholder="Start date"
          icon={<StartDatePropertyIcon className="h-3 w-3 flex-shrink-0" />}
          buttonVariant="border-with-text"
          disabled={disabled}
        />
        <DateDropdown
          value={null}
          onChange={(date) => void apply({ target_date: date ? renderFormattedPayloadDate(date) : null })}
          placeholder="Due date"
          icon={<DueDatePropertyIcon className="h-3 w-3 flex-shrink-0" />}
          buttonVariant="border-with-text"
          disabled={disabled}
        />
        <CycleDropdown
          value={null}
          projectId={project}
          onChange={(cycleId) => void apply({ cycle_id: cycleId })}
          buttonVariant="border-with-text"
          disabled={disabled}
        />
        <ModuleDropdown
          projectId={project}
          value={[]}
          multiple
          onChange={(moduleIds) => void apply({ module_ids: moduleIds })}
          buttonVariant="border-with-text"
          disabled={disabled}
        />
        <EstimateDropdown
          value={undefined}
          projectId={project}
          onChange={(estimatePoint) => void apply({ estimate_point: estimatePoint })}
          buttonVariant="border-with-text"
          disabled={disabled}
        />
      </div>
    </div>
  );
});
