// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The epic a board card belongs to, named above its title; hovering shows the epic's progress,
// dates, state, stories, points and owners, as Shortcut's story cards do.

import { Flag } from "lucide-react";
import useSWR from "swr";
import { Tooltip } from "@plane/propel/tooltip";
import { renderFormattedDate } from "@plane/utils";
import { ButtonAvatars } from "@/components/dropdowns/member/avatar";
import { agileService } from "@/services/agile.service";
import { epicProgress, type TEpic } from "./epics-data";

function EpicSummary({ epic }: { epic: TEpic }) {
  const progress = epicProgress(epic);
  return (
    <span className="flex w-64 flex-col gap-1.5 py-1">
      <span className="flex items-center gap-2 text-13 font-semibold text-primary">
        <Flag className="size-4 shrink-0 text-tertiary" />
        <span className="truncate">{epic.name}</span>
      </span>
      <span className="flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-layer-3">
          <span className="block h-full rounded-full bg-success-primary" style={{ width: `${progress}%` }} />
        </span>
        <span className="text-11 text-secondary">{progress}%</span>
      </span>
      {(epic.start_date || epic.target_date) && (
        <span className="text-11 text-tertiary">
          {epic.start_date ? renderFormattedDate(epic.start_date) : "No start"} →{" "}
          {epic.target_date ? renderFormattedDate(epic.target_date) : "No target"}
        </span>
      )}
      <span className="flex items-center gap-3 text-11 text-secondary">
        <span>{epic.state_name || "No state"}</span>
        <span>{epic.stories} stories</span>
        <span>{epic.points} points</span>
        {epic.owner_ids.length > 0 && <ButtonAvatars showTooltip={false} userIds={epic.owner_ids} size="sm" />}
      </span>
    </span>
  );
}

export function CardEpic({ workspaceSlug, issueId }: { workspaceSlug: string; issueId: string }) {
  // Same key as the Epics page: one request serves every card on the board.
  const { data } = useSWR(["workspace-epics", workspaceSlug], () => agileService.workspaceEpics(workspaceSlug));
  const epic = data?.epics.find((candidate) => candidate.story_ids.includes(issueId));
  if (!epic) return null;
  return (
    <Tooltip tooltipContent={<EpicSummary epic={epic} />} position="top-start" className="max-w-none">
      <span className="block truncate text-11 text-tertiary hover:text-secondary">{epic.name}</span>
    </Tooltip>
  );
}
