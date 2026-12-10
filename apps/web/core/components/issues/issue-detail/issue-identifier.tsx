/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { StateGroupIcon } from "@plane/propel/icons";
import { Tooltip } from "@plane/propel/tooltip";
import type { TIssueIdentifierProps } from "@plane/types";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { IdentifierText } from "@/components/issues/issue-detail/identifier-text";

export const IssueIdentifier = observer(function IssueIdentifier(props: TIssueIdentifierProps) {
  const { projectId, variant, size, displayProperties, enableClickToCopyIdentifier = false } = props;
  // store hooks
  const { getProjectIdentifierById } = useProject();
  const { getStateById } = useProjectState();
  const {
    issue: { getIssueById },
  } = useIssueDetail();
  // Determine if the component is using store data or not
  const isUsingStoreData = "issueId" in props;
  // derived values
  const issue = isUsingStoreData ? getIssueById(props.issueId) : null;
  const projectIdentifier = isUsingStoreData ? getProjectIdentifierById(projectId) : props.projectIdentifier;
  const issueSequenceId = isUsingStoreData ? issue?.sequence_id : props.issueSequenceId;
  const shouldRenderIssueID = displayProperties ? displayProperties.key : true;

  if (!shouldRenderIssueID) return null;

  const identifier = `${projectIdentifier}-${issueSequenceId}`;
  // Shortcut's ID hover card: the item's state and, for a sub-item, its parent.
  const state = getStateById(issue?.state_id);
  const parent = issue?.parent_id ? getIssueById(issue.parent_id) : undefined;
  const card = state && (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1.5">
        <StateGroupIcon stateGroup={state.group} color={state.color} className="size-3.5 flex-shrink-0" />
        {state.name}
      </span>
      {parent && (
        <span className="max-w-64 truncate">
          Sub-item of {getProjectIdentifierById(parent.project_id)}-{parent.sequence_id} {parent.name}
        </span>
      )}
    </div>
  );

  return (
    // The copy tooltip wins where the ID copies on click.
    <Tooltip tooltipHeading={identifier} tooltipContent={card} disabled={!card || enableClickToCopyIdentifier}>
      <div className="flex shrink-0 items-center space-x-2">
        <IdentifierText
          identifier={identifier}
          enableClickToCopyIdentifier={enableClickToCopyIdentifier}
          variant={variant}
          size={size}
        />
      </div>
    </Tooltip>
  );
});
