// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Timer } from "lucide-react";
import { slaHoursFor, slaStatus, type TSlaStatus } from "@incursion/edge-sync";
import { Tooltip } from "@incursion/propel/tooltip";
import { cn } from "@incursion/utils";
import { usePlan } from "@/components/pro/plan";
import { useProject } from "@/hooks/store/use-project";

const LOOK: Record<TSlaStatus, { label: string; className: string }> = {
  on_track: { label: "On track", className: "border-subtle text-secondary" },
  at_risk: { label: "At risk", className: "border-warning-subtle bg-warning-subtle text-warning-primary" },
  breached: { label: "Missed SLA", className: "border-danger-subtle bg-danger-subtle text-danger-primary" },
};

const span = (seconds: number) => {
  const minutes = Math.max(1, Math.round(Math.abs(seconds) / 60));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`;
};

type Props = {
  projectId: string | null | undefined;
  priority: string | null | undefined;
  slaStartedAt: number | null | undefined;
  stateGroup: string | undefined;
  isMobile?: boolean;
};

/** Where an open work item stands against its project's SLA (Project settings > SLAs); nothing when it has none. */
export const SlaBadge = observer(function SlaBadge(props: Props) {
  const { projectId, priority, slaStartedAt, stateGroup, isMobile = false } = props;
  const { getProjectById } = useProject();
  const { has } = usePlan(useParams().workspaceSlug?.toString());
  if (!has("sla") || !projectId || stateGroup === "completed" || stateGroup === "cancelled") return null;
  const hours = slaHoursFor(getProjectById(projectId)?.sla_hours ?? {}, priority);
  // ponytail: worked out on each render, not on a timer; a board left open updates on its next change.
  const now = Math.floor(Date.now() / 1000);
  const sla = slaStatus(slaStartedAt, hours, now);
  if (!sla) return null;
  const look = LOOK[sla.status];
  const left = sla.dueAt - now;
  const detail = left > 0 ? `Due in ${span(left)}` : `${span(left)} over`;
  return (
    <Tooltip
      tooltipHeading={`SLA: ${look.label}`}
      tooltipContent={`${detail} (${hours}h for ${priority})`}
      isMobile={isMobile}
    >
      <span
        className={cn(
          "flex h-5 shrink-0 items-center gap-1 rounded-sm border px-1.5 text-11 font-medium",
          look.className
        )}
      >
        <Timer className="size-3" aria-hidden />
        {sla.status === "on_track" ? span(left) : look.label}
      </span>
    </Tooltip>
  );
});
