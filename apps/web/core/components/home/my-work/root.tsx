/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Home > My work: the My open work and Upcoming due dates panels. Home's root lays them out.

import { useState } from "react";
import { observer } from "mobx-react";
import { StateGroupIcon } from "@plane/propel/icons";
import type { TStateGroups } from "@plane/types";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import {
  DUE_RANGES,
  groupOpenWork,
  isOverdue,
  OPEN_WORK_FILTERS,
  upcomingDue,
  type TDueRange,
  type TMyWorkItem,
  type TOpenWorkFilter,
} from "./helpers";
import {
  DueDateChip,
  Panel,
  PanelEmpty,
  PanelLoader,
  PanelSelect,
  useIdentifier,
  useMyWorkItems,
  WorkItemLink,
} from "./shared";

export type TPanelProps = { workspaceSlug: string; userId: string };

/** The state group from the state store, falling back to the one the list sent. */
const useGroupOf = () => {
  const { getStateById } = useProjectState();
  return (item: TMyWorkItem) => getStateById(item.state_id)?.group ?? item.state__group;
};

/** One line, as in Linear's lists: state, identifier, title, then the due date, with the project
 * name only where the panel is wide enough to leave the title whole. Every row is the person's own work, so it
 * shows no assignees. */
const WorkItemRow = observer(function WorkItemRow({
  item,
  workspaceSlug,
}: {
  item: TMyWorkItem;
  workspaceSlug: string;
}) {
  const { getStateById } = useProjectState();
  const { getProjectById } = useProject();
  const identifier = useIdentifier();
  const state = getStateById(item.state_id);
  return (
    <li>
      <WorkItemLink
        workspaceSlug={workspaceSlug}
        projectId={item.project_id}
        issueId={item.id}
        sequenceId={item.sequence_id}
        className="-mx-2 flex h-9 items-center gap-2.5 rounded-md px-2 hover:bg-layer-transparent-hover max-md:h-11"
      >
        <StateGroupIcon
          stateGroup={(state?.group ?? item.state__group ?? "backlog") as TStateGroups}
          color={state?.color}
          className="size-3.5 flex-shrink-0"
        />
        <span className="min-w-16 flex-shrink-0 text-12 whitespace-nowrap text-tertiary tabular-nums">
          {identifier(item)}
        </span>
        <span className="min-w-0 flex-1 truncate text-13 text-primary" title={item.name}>
          {item.name}
        </span>
        <span className="hidden max-w-[35%] flex-shrink truncate text-12 text-tertiary @lg:block">
          {getProjectById(item.project_id)?.name}
        </span>
        <DueDateChip date={item.target_date} />
      </WorkItemLink>
    </li>
  );
});

export const MyOpenWorkPanel = observer(function MyOpenWorkPanel({ workspaceSlug, userId }: TPanelProps) {
  const [filter, setFilter] = useState<TOpenWorkFilter>("todo_and_started");
  const { data, isLoading } = useMyWorkItems(workspaceSlug, userId);
  const groupOf = useGroupOf();
  const groups = groupOpenWork(data ?? [], filter, groupOf);
  return (
    <Panel
      title="My open work"
      count={data ? groups.reduce((sum, group) => sum + group.items.length, 0) : undefined}
      action={<PanelSelect label="Show" value={filter} options={OPEN_WORK_FILTERS} onChange={setFilter} />}
    >
      {isLoading && <PanelLoader />}
      {data && groups.length === 0 && <PanelEmpty>Nothing here. Work items assigned to you show up here.</PanelEmpty>}
      {groups.map((group) => (
        <div key={group.group} className="mb-2 last:mb-0">
          <h3 className="flex h-8 items-center gap-2 text-12 font-medium text-secondary">
            {group.label}
            <span className="text-tertiary tabular-nums">{group.items.length}</span>
          </h3>
          <ul className="flex flex-col">
            {group.items.map((item) => (
              <WorkItemRow key={item.id} item={item} workspaceSlug={workspaceSlug} />
            ))}
          </ul>
        </div>
      ))}
    </Panel>
  );
});

export const UpcomingDuePanel = observer(function UpcomingDuePanel({ workspaceSlug, userId }: TPanelProps) {
  const [range, setRange] = useState<TDueRange>("7");
  const { data, isLoading } = useMyWorkItems(workspaceSlug, userId);
  const groupOf = useGroupOf();
  const now = new Date();
  const items = upcomingDue(data ?? [], range, now, groupOf);
  const overdue = items.filter((item) => isOverdue(item.target_date, now)).length;
  return (
    <Panel
      title="Upcoming due dates"
      count={data ? items.length : undefined}
      action={<PanelSelect label="Due within" value={range} options={DUE_RANGES} onChange={setRange} />}
    >
      {isLoading && <PanelLoader />}
      {data && items.length === 0 && <PanelEmpty>No due dates coming up for your open work.</PanelEmpty>}
      {overdue > 0 && <p className="pt-2 pb-1 text-12 font-medium text-danger-primary">{overdue} overdue</p>}
      <ul className="flex flex-col">
        {items.map((item) => (
          <WorkItemRow key={item.id} item={item} workspaceSlug={workspaceSlug} />
        ))}
      </ul>
    </Panel>
  );
});
