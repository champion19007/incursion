// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The epic a board card belongs to, named above its title; hovering shows the epic's progress,
// dates, state, stories, points and owners, as Shortcut's story cards do.

import { FileText, Flag, MoveRight, SignalHigh } from "lucide-react";
import useSWR from "swr";
import { StateGroupIcon } from "@plane/propel/icons";
import { Tooltip } from "@plane/propel/tooltip";
import type { TStateGroups } from "@plane/types";
import { renderFormattedDate } from "@plane/utils";
import { ButtonAvatars } from "@/components/dropdowns/member/avatar";
import { agileService } from "@/services/agile.service";
import { epicProgress, type TEpic } from "./epics-data";

function EpicSummary({ epic }: { epic: TEpic }) {
  const progress = epicProgress(epic);
  return (
    <span className="flex w-80 gap-3">
      <Flag className="mt-0.5 size-6 shrink-0 text-[#8b90a3]" strokeWidth={1.5} />
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="truncate text-18 leading-snug font-semibold text-white">{epic.name}</span>
        <span className="flex items-center gap-3">
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
            <span className="block h-full rounded-full bg-[#5cb85c]" style={{ width: `${progress}%` }} />
          </span>
          <span className="text-14 font-semibold text-white">{progress}%</span>
        </span>
        {(epic.start_date || epic.target_date) && (
          <span className="flex items-center gap-2 text-13 text-[#a9adbd]">
            {epic.start_date ? renderFormattedDate(epic.start_date) : "No start date"}
            <MoveRight className="size-4" />
            {epic.target_date ? renderFormattedDate(epic.target_date) : "No target date"}
          </span>
        )}
        <span className="flex items-center gap-4 text-14 text-white">
          <span className="flex items-center gap-1.5 font-medium">
            <StateGroupIcon stateGroup={(epic.state_group || "backlog") as TStateGroups} className="size-4" />
            {epic.state_name || "No state"}
          </span>
          <span className="flex items-center gap-1" title="Stories">
            <FileText className="size-4 text-[#8b90a3]" />
            {epic.stories}
          </span>
          <span className="flex items-center gap-1" title="Points">
            <SignalHigh className="size-4 text-[#8b90a3]" />
            {epic.points}
          </span>
          {epic.owner_ids.length > 0 && (
            <span className="ml-auto">
              <ButtonAvatars showTooltip={false} userIds={epic.owner_ids} size="md" />
            </span>
          )}
        </span>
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
    <Tooltip variant="card" tooltipContent={<EpicSummary epic={epic} />} position="top-start">
      <span className="block truncate text-11 text-tertiary hover:text-secondary">{epic.name}</span>
    </Tooltip>
  );
}
