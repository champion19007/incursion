// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { ChevronRight } from "lucide-react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { cn } from "@incursion/utils";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration, AgileCycle, AgileFilters, AgileItem } from "@/services/agile.service";
import { CreateItemsDialog, EditItemDialog } from "./item-dialogs";
import { NewSprintButton } from "./new-sprint-button";
import { useAgileAction, useCanPlan } from "./planning-actions";
import { PlanningFilters } from "./planning-filters";
import { PlanningList } from "./planning-list";
import { AgileHeading, AgilePage, EmptyState, ListLoading, LoadFailed, Pager } from "./primitives";
import { RowDropZone, SprintSummary } from "./sprint-summary";

type Props = { workspaceSlug: string; projectId: string; config: AgileConfiguration };

/** Every sprint with the work in it: the running one first, then what is coming, then what ended. */
export const AgileSprints = observer(function AgileSprints({ workspaceSlug, projectId, config }: Props) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<AgileFilters>({});
  const canPlan = useCanPlan(workspaceSlug, projectId);
  const cycles = useSWR(["agile-cycles", workspaceSlug, projectId, page], () =>
    agileService.cycles(workspaceSlug, projectId, "", page)
  );
  return (
    <AgilePage>
      <AgileHeading title={t("agile.workbench.sprints")} description={t("agile.backlog.sprints_purpose")}>
        {canPlan && <NewSprintButton projectId={projectId} variant="primary" />}
      </AgileHeading>
      {cycles.data?.count !== 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <PlanningFilters config={config} value={filters} onChange={setFilters} />
        </div>
      )}
      {cycles.isLoading && <ListLoading />}
      {cycles.error && !cycles.data && (
        <LoadFailed message={t("agile.backlog.sprints_failed")} onRetry={() => void cycles.mutate()} />
      )}
      {cycles.data?.count === 0 && (
        <EmptyState
          title={t("agile.workbench.first_sprint_title")}
          action={canPlan && <NewSprintButton projectId={projectId} variant="primary" />}
        >
          {t("agile.workbench.first_sprint_body")}
        </EmptyState>
      )}
      <div className="flex flex-col gap-4">
        {cycles.data?.results.map((cycle) => (
          <Sprint
            key={cycle.id}
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            config={config}
            cycle={cycle}
            filters={filters}
            canPlan={canPlan}
          />
        ))}
      </div>
      <Pager page={page} next={cycles.data?.next_page} onPage={setPage} />
    </AgilePage>
  );
});

/** One sprint and its work items, which load when it is opened. */
const Sprint = observer(function Sprint({
  workspaceSlug,
  projectId,
  config,
  cycle,
  filters,
  canPlan,
}: Props & { cycle: AgileCycle; filters: AgileFilters; canPlan: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(cycle.status !== "ended");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<AgileItem | null>(null);
  const [parent, setParent] = useState<AgileItem | null>(null);
  const action = useAgileAction(workspaceSlug, projectId);
  // The filters are shared by every sprint; the page is this one's.
  const asked: AgileFilters = { ...filters, page, cycle: cycle.id, order: "sprint" };
  const work = useSWR(
    open ? ["agile-backlog", workspaceSlug, projectId, asked] : null,
    () => agileService.backlog(workspaceSlug, projectId, asked),
    { keepPreviousData: true }
  );
  const items = work.data?.results ?? [];
  const planning = canPlan && cycle.status !== "ended";
  return (
    <RowDropZone
      projectId={projectId}
      listId={cycle.id}
      disabled={!planning}
      onDrop={(id) =>
        void action.run(
          () => agileService.assign(workspaceSlug, projectId, [id], cycle.id, true),
          t("agile.workbench.allocated_to", { name: cycle.name })
        )
      }
      className="overflow-hidden rounded-lg border border-subtle"
    >
      <div className="flex items-start gap-2 px-3 py-3">
        <button
          type="button"
          aria-expanded={open}
          aria-label={t("agile.backlog.toggle_sprint", { name: cycle.name })}
          onClick={() => setOpen(!open)}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-secondary hover:bg-layer-transparent-hover"
        >
          <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} />
        </button>
        <div className="min-w-0 flex-1">
          <SprintSummary
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            cycle={cycle}
            canPlan={canPlan}
            onCapacity={(points) =>
              action.run(() => agileService.setAvailability(workspaceSlug, projectId, cycle.id, points))
            }
          />
        </div>
      </div>
      {open && (
        <div className="border-t border-subtle">
          {selected.length > 0 && (
            <div className="flex min-h-11 items-center gap-3 border-b border-subtle bg-layer-1 px-4 text-13">
              <span className="font-medium text-primary">
                {t("agile.workbench.selected_count", { count: selected.length })}
              </span>
              <button
                type="button"
                disabled={action.busy}
                className="cursor-pointer text-primary underline"
                onClick={async () => {
                  const done = await action.run(
                    () => agileService.assign(workspaceSlug, projectId, selected, null, true),
                    t("agile.workbench.allocation_saved")
                  );
                  if (done) setSelected([]);
                }}
              >
                {t("agile.backlog.move_to_backlog")}
              </button>
              <button
                type="button"
                className="cursor-pointer text-secondary hover:text-primary"
                onClick={() => setSelected([])}
              >
                {t("agile.workbench.clear")}
              </button>
            </div>
          )}
          {work.isLoading && !work.data && <ListLoading rows={3} />}
          {work.error && !work.data && (
            <LoadFailed message={t("agile.workbench.could_not_load_items")} onRetry={() => void work.mutate()} />
          )}
          {items.length > 0 && (
            <PlanningList
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              listId={cycle.id}
              items={items}
              config={config}
              canPlan={planning}
              action={action}
              selected={selected}
              onSelect={setSelected}
              onEdit={setEditing}
              onAddTasks={setParent}
            />
          )}
          {work.data?.count === 0 && (
            <p className="px-4 py-5 text-13 text-secondary">
              {cycle.total > 0 ? t("agile.workbench.no_matching_title") : t("agile.backlog.sprint_empty")}
            </p>
          )}
          <div className="px-4 [&>nav]:mb-3">
            <Pager page={page} next={work.data?.next_page} onPage={setPage} />
          </div>
        </div>
      )}
      {editing && (
        <EditItemDialog
          key={editing.id}
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          action={action}
          item={editing}
          config={config}
          onClose={() => setEditing(null)}
        />
      )}
      {parent && (
        <CreateItemsDialog
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          action={action}
          parent={parent}
          onClose={() => setParent(null)}
        />
      )}
    </RowDropZone>
  );
});
