/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import type { Control } from "react-hook-form";
import { Controller } from "react-hook-form";
import { Briefcase } from "lucide-react";
import { ETabIndices, EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { usePlatformOS } from "@incursion/hooks";
import { useTranslation } from "@incursion/i18n";
import {
  CycleIcon,
  DueDatePropertyIcon,
  EstimatePropertyIcon,
  LabelPropertyIcon,
  MembersPropertyIcon,
  ModuleIcon,
  ParentPropertyIcon,
  PriorityPropertyIcon,
  StartDatePropertyIcon,
  StatePropertyIcon,
} from "@incursion/propel/icons";
// types
import type { ISearchIssueResponse, TIssue } from "@incursion/types";
// ui
import { CustomMenu } from "@incursion/ui";
import { getDate, renderFormattedPayloadDate, getTabIndex } from "@incursion/utils";
// components
import { FieldColumn, FieldTile, FieldTileGroup } from "@/components/common/field-tile";
import { CycleDropdown } from "@/components/dropdowns/cycle";
import { DateDropdown } from "@/components/dropdowns/date";
import { EstimateDropdown } from "@/components/dropdowns/estimate";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { ModuleDropdown } from "@/components/dropdowns/module/dropdown";
import { PriorityDropdown } from "@/components/dropdowns/priority";
import { StateDropdown } from "@/components/dropdowns/state/dropdown";
import { ParentIssuesListModal } from "@/components/issues/parent-issues-list-modal";
import { IssueLabelSelect } from "@/components/issues/select";
import { IssueIdentifier } from "@/components/issues/issue-detail/issue-identifier";
// hooks
import { useProjectEstimates } from "@/hooks/store/estimates";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
// local imports
import { IssueProjectSelect } from "./project-select";

// Every dropdown in a tile: no border, full width, the value as plain text (the tile draws the frame).
const tileDropdownProps = {
  buttonVariant: "transparent-with-text",
  className: "w-full",
  buttonContainerClassName: "w-full text-left hover:bg-transparent",
  buttonClassName: "h-auto w-full justify-start px-0 py-0 text-13 font-medium text-primary hover:bg-transparent",
} as const;

const tileButtonClassName = "flex w-full min-w-0 items-center gap-1.5 text-left text-13 font-medium text-primary";

type TIssueDefaultPropertiesProps = {
  control: Control<TIssue>;
  id: string | undefined;
  projectId: string | null;
  workspaceSlug: string;
  selectedParentIssue: ISearchIssueResponse | null;
  startDate: string | null;
  targetDate: string | null;
  parentId: string | null;
  isDraft: boolean;
  isProjectSelectionDisabled: boolean;
  handleFormChange: () => void;
  setSelectedParentIssue: (issue: ISearchIssueResponse) => void;
};

export const IssueDefaultProperties = observer(function IssueDefaultProperties(props: TIssueDefaultPropertiesProps) {
  const {
    control,
    id,
    projectId,
    workspaceSlug,
    selectedParentIssue,
    startDate,
    targetDate,
    parentId,
    isDraft,
    isProjectSelectionDisabled,
    handleFormChange,
    setSelectedParentIssue,
  } = props;
  // states
  const [parentIssueListModalOpen, setParentIssueListModalOpen] = useState(false);
  // store hooks
  const { t } = useTranslation();
  const { areEstimateEnabledByProjectId } = useProjectEstimates();
  const { getProjectById } = useProject();
  const { isMobile } = usePlatformOS();
  const { allowPermissions } = useUserPermissions();
  // derived values
  const projectDetails = getProjectById(projectId);

  const { getIndex } = getTabIndex(ETabIndices.ISSUE_FORM, isMobile);

  const canCreateLabel =
    projectId && allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT, workspaceSlug, projectId);

  const minDate = getDate(startDate);
  minDate?.setDate(minDate.getDate());

  const maxDate = getDate(targetDate);
  maxDate?.setDate(maxDate.getDate());

  const showModule = !!projectDetails?.module_view && !!workspaceSlug;
  const showCycle = !!projectDetails?.cycle_view;

  return (
    <FieldColumn>
      <FieldTileGroup>
        <FieldTile label="Project" icon={<Briefcase className="size-4" />}>
          <IssueProjectSelect
            control={control}
            disabled={isProjectSelectionDisabled}
            handleFormChange={handleFormChange}
          />
        </FieldTile>
        <FieldTile label="State" icon={<StatePropertyIcon className="size-4" />}>
          <Controller
            control={control}
            name="state_id"
            render={({ field: { value, onChange } }) => (
              <StateDropdown
                value={value}
                onChange={(stateId) => {
                  onChange(stateId);
                  handleFormChange();
                }}
                projectId={projectId ?? undefined}
                {...tileDropdownProps}
                tabIndex={getIndex("state_id")}
                isForWorkItemCreation={!id}
              />
            )}
          />
        </FieldTile>
      </FieldTileGroup>

      <FieldTileGroup>
        {showModule && (
          <FieldTile label="Module" icon={<ModuleIcon className="size-4" />}>
            <Controller
              control={control}
              name="module_ids"
              render={({ field: { value, onChange } }) => (
                <ModuleDropdown
                  projectId={projectId ?? undefined}
                  value={value ?? []}
                  onChange={(moduleIds) => {
                    onChange(moduleIds);
                    handleFormChange();
                  }}
                  placeholder="No module"
                  {...tileDropdownProps}
                  hideIcon
                  tabIndex={getIndex("module_ids")}
                  multiple
                  showCount
                />
              )}
            />
          </FieldTile>
        )}
        {showCycle && (
          <FieldTile label="Cycle" icon={<CycleIcon className="size-4" />}>
            <Controller
              control={control}
              name="cycle_id"
              render={({ field: { value, onChange } }) => (
                <CycleDropdown
                  projectId={projectId ?? undefined}
                  onChange={(cycleId) => {
                    onChange(cycleId);
                    handleFormChange();
                  }}
                  placeholder="No cycle"
                  value={value}
                  {...tileDropdownProps}
                  hideIcon
                  tabIndex={getIndex("cycle_id")}
                />
              )}
            />
          </FieldTile>
        )}
        <FieldTile label="Parent" icon={<ParentPropertyIcon className="size-4" />}>
          {parentId ? (
            <CustomMenu
              customButton={
                <span className={tileButtonClassName}>
                  {selectedParentIssue?.project_id && (
                    <IssueIdentifier
                      projectId={selectedParentIssue.project_id}
                      issueTypeId={selectedParentIssue.type_id}
                      projectIdentifier={selectedParentIssue?.project__identifier}
                      issueSequenceId={selectedParentIssue.sequence_id}
                      size="xs"
                    />
                  )}
                  <span className="truncate">{selectedParentIssue?.name}</span>
                </span>
              }
              placement="bottom-start"
              className="w-full"
              customButtonClassName="w-full"
              tabIndex={getIndex("parent_id")}
            >
              <>
                <CustomMenu.MenuItem className="!p-1" onClick={() => setParentIssueListModalOpen(true)}>
                  {t("change_parent_issue")}
                </CustomMenu.MenuItem>
                <Controller
                  control={control}
                  name="parent_id"
                  render={({ field: { onChange } }) => (
                    <CustomMenu.MenuItem
                      className="!p-1"
                      onClick={() => {
                        onChange(null);
                        handleFormChange();
                      }}
                    >
                      {t("remove_parent_issue")}
                    </CustomMenu.MenuItem>
                  )}
                />
              </>
            </CustomMenu>
          ) : (
            <button
              type="button"
              className={tileButtonClassName}
              onClick={() => setParentIssueListModalOpen(true)}
              tabIndex={getIndex("parent_id")}
            >
              None
            </button>
          )}
        </FieldTile>
      </FieldTileGroup>

      <FieldTileGroup>
        <FieldTile label="Assignees" icon={<MembersPropertyIcon className="size-4" />}>
          <Controller
            control={control}
            name="assignee_ids"
            render={({ field: { value, onChange } }) => (
              <MemberDropdown
                projectId={projectId ?? undefined}
                value={value}
                onChange={(assigneeIds) => {
                  onChange(assigneeIds);
                  handleFormChange();
                }}
                {...tileDropdownProps}
                placeholder="Nobody"
                showUserDetails
                multiple
                tabIndex={getIndex("assignee_ids")}
              />
            )}
          />
        </FieldTile>
        <FieldTile label="Priority" icon={<PriorityPropertyIcon className="size-4" />}>
          <Controller
            control={control}
            name="priority"
            render={({ field: { value, onChange } }) => (
              <PriorityDropdown
                value={value}
                onChange={(priority) => {
                  onChange(priority);
                  handleFormChange();
                }}
                {...tileDropdownProps}
                tabIndex={getIndex("priority")}
              />
            )}
          />
        </FieldTile>
      </FieldTileGroup>

      <FieldTileGroup>
        {projectId && areEstimateEnabledByProjectId(projectId) && (
          <FieldTile label="Estimate" icon={<EstimatePropertyIcon className="size-4" />}>
            <Controller
              control={control}
              name="estimate_point"
              render={({ field: { value, onChange } }) => (
                <EstimateDropdown
                  value={value || undefined}
                  onChange={(estimatePoint) => {
                    onChange(estimatePoint);
                    handleFormChange();
                  }}
                  projectId={projectId}
                  {...tileDropdownProps}
                  tabIndex={getIndex("estimate_point")}
                  placeholder="None"
                />
              )}
            />
          </FieldTile>
        )}
        <FieldTile label="Start date" icon={<StartDatePropertyIcon className="size-4" />}>
          <Controller
            control={control}
            name="start_date"
            render={({ field: { value, onChange } }) => (
              <DateDropdown
                value={value}
                onChange={(date) => {
                  onChange(date ? renderFormattedPayloadDate(date) : null);
                  handleFormChange();
                }}
                {...tileDropdownProps}
                hideIcon
                maxDate={maxDate ?? undefined}
                placeholder="No date"
                tabIndex={getIndex("start_date")}
              />
            )}
          />
        </FieldTile>
        <FieldTile label="Due date" icon={<DueDatePropertyIcon className="size-4" />}>
          <Controller
            control={control}
            name="target_date"
            render={({ field: { value, onChange } }) => (
              <DateDropdown
                value={value}
                onChange={(date) => {
                  onChange(date ? renderFormattedPayloadDate(date) : null);
                  handleFormChange();
                }}
                {...tileDropdownProps}
                hideIcon
                minDate={minDate ?? undefined}
                placeholder="No date"
                tabIndex={getIndex("target_date")}
              />
            )}
          />
        </FieldTile>
      </FieldTileGroup>

      <FieldTileGroup>
        <FieldTile label="Labels" icon={<LabelPropertyIcon className="size-4" />}>
          <Controller
            control={control}
            name="label_ids"
            render={({ field: { value, onChange } }) => (
              <IssueLabelSelect
                value={value}
                onChange={(labelIds) => {
                  onChange(labelIds);
                  handleFormChange();
                }}
                projectId={projectId ?? undefined}
                label={value?.length ? undefined : <span className="text-13 font-medium text-primary">None</span>}
                buttonContainerClassName="w-full"
                tabIndex={getIndex("label_ids")}
                createLabelEnabled={!!canCreateLabel}
              />
            )}
          />
        </FieldTile>
      </FieldTileGroup>

      <Controller
        control={control}
        name="parent_id"
        render={({ field: { onChange } }) => (
          <ParentIssuesListModal
            isOpen={parentIssueListModalOpen}
            handleClose={() => setParentIssueListModalOpen(false)}
            onChange={(issue) => {
              onChange(issue.id);
              handleFormChange();
              setSelectedParentIssue(issue);
            }}
            projectId={projectId ?? undefined}
            issueId={isDraft ? undefined : id}
          />
        )}
      />
    </FieldColumn>
  );
});
