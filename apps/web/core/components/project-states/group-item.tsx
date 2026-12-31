/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState, useRef } from "react";
import { observer } from "mobx-react";

// package imports
import { STATE_TRACKER_ELEMENTS } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { PlusIcon, ChevronDownIcon } from "@incursion/propel/icons";
import type { IState, TStateGroups, TStateOperationsCallbacks } from "@incursion/types";
import { cn } from "@incursion/utils";
// components
import { SETTINGS_CARD } from "@/components/settings/section";
import { StateList, StateCreate } from "@/components/project-states";

type TGroupItem = {
  groupKey: TStateGroups;
  groupsExpanded: Partial<TStateGroups>[];
  groupedStates: Record<string, IState[]>;
  states: IState[];
  stateOperationsCallbacks: TStateOperationsCallbacks;
  isEditable: boolean;
  shouldTrackEvents: boolean;
  groupItemClassName?: string;
  stateItemClassName?: string;
  handleGroupCollapse: (groupKey: TStateGroups) => void;
  handleExpand: (groupKey: TStateGroups) => void;
};

export const GroupItem = observer(function GroupItem(props: TGroupItem) {
  const {
    groupKey,
    groupedStates,
    states,
    groupsExpanded,
    isEditable,
    stateOperationsCallbacks,
    shouldTrackEvents,
    groupItemClassName,
    stateItemClassName,
    handleExpand,
    handleGroupCollapse,
  } = props;
  // refs
  const dropElementRef = useRef<HTMLDivElement | null>(null);
  // package hooks
  const { t } = useTranslation();
  // state
  const [createState, setCreateState] = useState(false);
  // derived values
  const currentStateExpanded = groupsExpanded.includes(groupKey);
  const shouldShowEmptyState = states.length === 0 && currentStateExpanded && !createState;

  return (
    <section className={groupItemClassName} ref={dropElementRef}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={currentStateExpanded}
          className="flex items-center gap-2 text-13 font-semibold text-primary capitalize"
          onClick={() => (!currentStateExpanded ? handleExpand(groupKey) : handleGroupCollapse(groupKey))}
        >
          <ChevronDownIcon
            className={cn("size-3.5 text-tertiary transition-transform", !currentStateExpanded && "-rotate-90")}
          />
          {groupKey}
          <span className="font-normal text-tertiary tabular-nums">{states.length}</span>
        </button>
        {isEditable && (
          <button
            type="button"
            aria-label={`Add a state to ${groupKey}`}
            data-ph-element={STATE_TRACKER_ELEMENTS.STATE_GROUP_ADD_BUTTON}
            className="grid size-7 place-items-center rounded-md text-secondary hover:bg-layer-1-hover hover:text-primary disabled:opacity-50 max-md:size-10"
            onClick={() => {
              handleExpand(groupKey);
              setCreateState(true);
            }}
            disabled={createState}
          >
            <PlusIcon className="size-4" />
          </button>
        )}
      </div>

      {(currentStateExpanded || createState) && (
        <div className={cn(SETTINGS_CARD, "overflow-hidden")}>
          {shouldShowEmptyState && (
            <p className="px-4 py-3.5 text-13 text-tertiary">
              {t("project_settings.states.empty_state.title", { groupKey })}
            </p>
          )}
          {currentStateExpanded && (
            <StateList
              groupKey={groupKey}
              groupedStates={groupedStates}
              states={states}
              disabled={!isEditable}
              stateOperationsCallbacks={stateOperationsCallbacks}
              shouldTrackEvents={shouldTrackEvents}
              stateItemClassName={stateItemClassName}
            />
          )}
          {isEditable && createState && (
            <StateCreate
              groupKey={groupKey}
              handleClose={() => setCreateState(false)}
              createStateCallback={stateOperationsCallbacks.createState}
              shouldTrackEvents={shouldTrackEvents}
            />
          )}
        </div>
      )}
    </section>
  );
});
