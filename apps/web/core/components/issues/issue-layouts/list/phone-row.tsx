// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { MouseEvent } from "react";
import { observer } from "mobx-react";
import { ChevronRightIcon } from "@incursion/propel/icons";
import type { IIssueDisplayProperties, TIssue } from "@incursion/types";
import { cn } from "@incursion/utils";
import { ButtonAvatars } from "@/components/dropdowns/member/avatar";
import { StateDropdown } from "@/components/dropdowns/state/dropdown";
import { IssueIdentifier } from "@/components/issues/issue-detail/issue-identifier";
import { IssueProperties } from "@/components/issues/issue-layouts/properties";

type Props = {
  issue: TIssue;
  displayProperties: IIssueDisplayProperties | undefined;
  updateIssue: ((projectId: string | null, issueId: string, data: Partial<TIssue>) => Promise<void>) | undefined;
  canEdit: boolean;
  isEpic: boolean;
  isExpanded: boolean;
  /** Only for items that have sub-items. */
  onToggleExpand?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** Pixels, for sub-items. */
  indent: number;
};

const keepRowClosed = (event: MouseEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

/**
 * A work item on a phone: the state (tap to change it), the title in full, and its details in one quiet
 * line. Everything but the state and the sub-item arrow opens the item.
 */
export const PhoneIssueRow = observer(function PhoneIssueRow(props: Props) {
  const { issue, displayProperties, updateIssue, canEdit, isEpic, isExpanded, onToggleExpand, indent } = props;

  return (
    <div className="flex w-full items-start gap-1" style={{ paddingLeft: indent }}>
      {displayProperties?.state && (
        // oxlint-disable-next-line jsx_a11y/click-events-have-key-events, jsx_a11y/no-static-element-interactions
        <div className="-ml-3 grid size-11 shrink-0 place-items-center" onClick={keepRowClosed}>
          <StateDropdown
            value={issue.state_id}
            onChange={(stateId) => updateIssue?.(issue.project_id, issue.id, { state_id: stateId })}
            projectId={issue.project_id ?? undefined}
            disabled={!canEdit}
            buttonVariant="transparent-without-text"
            renderByDefault
          />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1 py-2">
        <p className="line-clamp-2 text-14 leading-snug font-medium break-words text-primary">{issue.name}</p>
        {/* Details are for reading here: a tap on them opens the item, where they can be changed. */}
        <div className="pointer-events-none flex flex-wrap items-center gap-x-2 gap-y-1 text-12 text-tertiary [&_.clickable]:!min-h-0">
          {displayProperties?.key && issue.project_id && (
            <IssueIdentifier
              issueId={issue.id}
              projectId={issue.project_id}
              size="xs"
              variant="tertiary"
              displayProperties={displayProperties}
            />
          )}
          <IssueProperties
            className="contents"
            issue={issue}
            isReadOnly
            updateIssue={undefined}
            displayProperties={displayProperties && { ...displayProperties, state: false, assignee: false }}
            activeLayout="Phone list"
            isEpic={isEpic}
          />
        </div>
      </div>
      {displayProperties?.assignee && issue.assignee_ids?.length > 0 && (
        <div className="flex h-11 shrink-0 items-center">
          <ButtonAvatars showTooltip={false} userIds={issue.assignee_ids} size="md" />
        </div>
      )}
      {onToggleExpand && (
        <button
          type="button"
          aria-label={isExpanded ? "Hide sub-items" : "Show sub-items"}
          aria-expanded={isExpanded}
          onClick={onToggleExpand}
          className="-mr-3 grid size-11 shrink-0 place-items-center text-tertiary"
        >
          <ChevronRightIcon className={cn("size-4", { "rotate-90": isExpanded })} strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
});
