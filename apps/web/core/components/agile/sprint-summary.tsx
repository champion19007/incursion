// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { useTranslation } from "@incursion/i18n";
import { Badge } from "@incursion/propel/badge";
import { Button } from "@incursion/propel/button";
import { Popover } from "@incursion/propel/popover";
import { cn } from "@incursion/utils";
import type { AgileCycle } from "@/services/agile.service";
import { sprintDates } from "./planning-actions";
import { ROW_TYPE } from "./planning-row";

const STATUS_BADGE = { current: "success", upcoming: "brand", draft: "neutral", ended: "neutral" } as const;

type Props = {
  workspaceSlug: string;
  projectId: string;
  cycle: AgileCycle;
  canPlan: boolean;
  onCapacity: (points: number | null) => Promise<boolean>;
};

/** A sprint at a glance: when it runs, how far it is, and its points against what the team can take on. */
export function SprintSummary({ workspaceSlug, projectId, cycle, canPlan, onCapacity }: Props) {
  const { t } = useTranslation();
  const over = cycle.availability !== null && Number(cycle.points) > cycle.availability;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          to={`/${workspaceSlug}/projects/${projectId}/cycles/${cycle.id}`}
          className="truncate text-14 font-medium text-primary hover:underline"
        >
          {cycle.name}
        </Link>
        <Badge variant={STATUS_BADGE[cycle.status]}>{t(`agile.backlog.sprint_${cycle.status}`)}</Badge>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-12 text-secondary">
        <span>{sprintDates(cycle) ?? t("agile.backlog.no_dates")}</span>
        <span>
          {cycle.total === 0
            ? t("agile.backlog.nothing_planned")
            : t("agile.backlog.done_of", { done: cycle.completed, total: cycle.total })}
        </span>
        {cycle.blocked > 0 && (
          <span className="font-medium text-danger-primary">
            {t("agile.workbench.blocked_count", { count: cycle.blocked })}
          </span>
        )}
        <Capacity cycle={cycle} over={over} canPlan={canPlan && cycle.status !== "ended"} onSave={onCapacity} />
      </div>
      {cycle.total > 0 && (
        <progress
          className="h-1 w-full appearance-none overflow-hidden rounded-full bg-layer-3 [&::-moz-progress-bar]:bg-success-primary [&::-webkit-progress-bar]:bg-layer-3 [&::-webkit-progress-value]:bg-success-primary"
          aria-label={t("agile.workbench.cycle_completed", { name: cycle.name })}
          max={cycle.total}
          value={cycle.completed}
        />
      )}
    </div>
  );
}

/** "13 of 20 points"; pressing it sets how many the team can take on. */
function Capacity({
  cycle,
  over,
  canPlan,
  onSave,
}: {
  cycle: AgileCycle;
  over: boolean;
  canPlan: boolean;
  onSave: Props["onCapacity"];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const text =
    cycle.availability === null
      ? t("agile.backlog.points", { points: cycle.points })
      : t("agile.backlog.points_of", { points: cycle.points, capacity: cycle.availability });
  const label = <span className={cn(over && "font-medium text-danger-primary")}>{text}</span>;
  if (!canPlan) return label;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Button
        title={t("agile.backlog.set_capacity")}
        className="cursor-pointer rounded-sm underline decoration-dotted underline-offset-2 hover:text-primary"
      >
        {label}
      </Popover.Button>
      <Popover.Panel
        side="bottom"
        align="start"
        positionerClassName="z-30"
        className="w-72 rounded-lg border border-subtle bg-surface-1 p-3 shadow-raised-200 outline-none"
      >
        <form
          className="flex flex-col gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            const value = String(new FormData(event.currentTarget).get("capacity")).trim();
            if (await onSave(value === "" ? null : Number(value))) setOpen(false);
          }}
        >
          <label className="flex flex-col gap-1.5 text-13 font-medium text-primary">
            {t("agile.backlog.capacity")}
            <input
              name="capacity"
              type="number"
              min="0"
              max="100000"
              step="any"
              defaultValue={cycle.availability ?? ""}
              className="font-normal h-8 rounded-md border border-subtle bg-layer-1 px-2 text-13 focus-visible:border-accent-strong focus-visible:outline-none"
            />
          </label>
          <p className="text-12 leading-5 text-secondary">{t("agile.backlog.capacity_hint")}</p>
          <Button type="submit" variant="primary" size="lg" className="self-end">
            {t("agile.backlog.save_capacity")}
          </Button>
        </form>
      </Popover.Panel>
    </Popover>
  );
}

/** A box that takes work items dropped on it, wherever in it they land. */
export function RowDropZone({
  projectId,
  listId,
  disabled,
  onDrop,
  className,
  children,
}: {
  projectId: string;
  listId: string;
  disabled: boolean;
  onDrop: (sourceId: string) => void;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const drop = useRef(onDrop);
  useEffect(() => {
    drop.current = onDrop;
  });
  useEffect(() => {
    if (!ref.current || disabled) return;
    return dropTargetForElements({
      element: ref.current,
      canDrop: ({ source }) =>
        source.data.type === ROW_TYPE && source.data.projectId === projectId && source.data.listId !== listId,
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: ({ source, location, self }) => {
        setOver(false);
        // A row inside took it, and put it in its place.
        if (location.current.dropTargets[0]?.element === self.element) drop.current(String(source.data.id));
      },
    });
  }, [projectId, listId, disabled]);
  return (
    <div ref={ref} className={cn("transition-shadow", className, over && "ring-2 ring-accent-strong")}>
      {children}
    </div>
  );
}
