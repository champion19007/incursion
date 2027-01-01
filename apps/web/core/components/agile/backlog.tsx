// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { Download, Plus } from "lucide-react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { CustomSelect } from "@incursion/ui";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration, AgileFilters, AgileItem } from "@/services/agile.service";
import { downloadCsv } from "./download-csv";
import { CreateItemsDialog, EditItemDialog } from "./item-dialogs";
import { NewSprintButton } from "./new-sprint-button";
import { useAgileAction, useCanPlan } from "./planning-actions";
import { PlanningFilters } from "./planning-filters";
import { PlanningList } from "./planning-list";
import { AgileHeading, AgilePage, EmptyState, ListLoading, LoadFailed, Pager } from "./primitives";
import { RowDropZone, SprintSummary } from "./sprint-summary";

/** What the list holds. "unplanned" is the backlog proper: open work that no running sprint has. */
const SHOWN = {
  unplanned: { cycle: "backlog", open: true },
  open: { open: true },
  all: {},
} satisfies Record<string, AgileFilters>;
type TShown = keyof typeof SHOWN;

type Props = { workspaceSlug: string; projectId: string; config: AgileConfiguration };

/** The work nobody has planned yet, in order of importance, beside the sprints it can go into. */
export const AgileBacklog = observer(function AgileBacklog({ workspaceSlug, projectId, config }: Props) {
  const { t } = useTranslation();
  const [shown, setShown] = useState<TShown>("unplanned");
  const [filters, setFilters] = useState<AgileFilters>({ page: 1 });
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<AgileItem | null>(null);
  /** null: closed; "new": new work; an item: new tasks under it. */
  const [creating, setCreating] = useState<AgileItem | "new" | null>(null);
  const action = useAgileAction(workspaceSlug, projectId);
  const canPlan = useCanPlan(workspaceSlug, projectId);
  const asked: AgileFilters = { ...SHOWN[shown], ...filters, order: "backlog" };
  const backlog = useSWR(
    ["agile-backlog", workspaceSlug, projectId, asked],
    () => agileService.backlog(workspaceSlug, projectId, asked),
    { keepPreviousData: true }
  );
  // Running, coming and undated sprints come first, so the first page has all that work can go into.
  const cycles = useSWR(["agile-cycles", workspaceSlug, projectId, 1], () =>
    agileService.cycles(workspaceSlug, projectId)
  );
  const items = backlog.data?.results ?? [];
  const sprints = cycles.data?.results.filter((cycle) => cycle.status !== "ended") ?? [];
  const filtered = Object.entries(filters).some(([key, value]) => key !== "page" && value);
  const show = (next: AgileFilters) => {
    setFilters(next);
    setSelected([]);
  };
  const plan = async (ids: string[], sprint: { id: string; name: string }) => {
    const done = await action.run(
      () => agileService.assign(workspaceSlug, projectId, ids, sprint.id, true),
      t("agile.workbench.allocated_to", { name: sprint.name })
    );
    if (done) setSelected([]);
  };
  const shownNames: Record<TShown, string> = {
    unplanned: t("agile.backlog.show_unplanned"),
    open: t("agile.backlog.show_open"),
    all: t("agile.backlog.show_all"),
  };
  const newItem = canPlan && (
    <Button variant="primary" size="xl" prependIcon={<Plus />} onClick={() => setCreating("new")}>
      {t("agile.workbench.new_work_item")}
    </Button>
  );

  return (
    <AgilePage>
      <AgileHeading title={t("agile.workbench.view_backlog")} description={t("agile.backlog.purpose")}>
        {newItem}
      </AgileHeading>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <PlanningFilters config={config} value={filters} onChange={show} />
        <CustomSelect
          value={shown}
          label={shownNames[shown]}
          onChange={(next: TShown) => {
            setShown(next);
            show({ ...filters, page: 1 });
          }}
          buttonClassName="h-8 rounded-md border border-subtle px-2.5 text-13 font-medium text-primary"
        >
          {(Object.keys(SHOWN) as TShown[]).map((key) => (
            <CustomSelect.Option key={key} value={key}>
              {shownNames[key]}
            </CustomSelect.Option>
          ))}
        </CustomSelect>
        <Button
          variant="ghost"
          size="xl"
          className="ml-auto max-md:hidden"
          prependIcon={<Download />}
          onClick={() => void action.run(() => downloadCsv(workspaceSlug, projectId, asked))}
        >
          {t("agile.backlog.download_csv")}
        </Button>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section aria-label={t("agile.workbench.view_backlog")} className="min-w-0">
          <div className="overflow-hidden rounded-lg border border-subtle">
            {selected.length > 0 && (
              <div className="flex min-h-11 flex-wrap items-center gap-2 border-b border-subtle bg-layer-1 px-4 py-1.5 text-13">
                <span className="font-medium text-primary">
                  {t("agile.workbench.selected_count", { count: selected.length })}
                </span>
                {sprints.length > 0 && (
                  <CustomSelect
                    value=""
                    label={t("agile.backlog.move_to_sprint")}
                    onChange={(id: string) => {
                      const sprint = sprints.find((cycle) => cycle.id === id);
                      if (sprint) void plan(selected, sprint);
                    }}
                    disabled={action.busy}
                    buttonClassName="h-7 rounded-md border border-subtle px-2 text-13 text-primary"
                  >
                    {sprints.map((cycle) => (
                      <CustomSelect.Option key={cycle.id} value={cycle.id}>
                        {cycle.name}
                      </CustomSelect.Option>
                    ))}
                  </CustomSelect>
                )}
                <Button variant="ghost" size="lg" onClick={() => setSelected([])}>
                  {t("agile.workbench.clear")}
                </Button>
              </div>
            )}
            {backlog.isLoading && !backlog.data && <ListLoading />}
            {backlog.error && !backlog.data && (
              <LoadFailed message={t("agile.workbench.could_not_load_items")} onRetry={() => void backlog.mutate()} />
            )}
            {items.length > 0 && (
              <PlanningList
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                listId="backlog"
                items={items}
                config={config}
                canPlan={canPlan}
                action={action}
                selected={selected}
                onSelect={setSelected}
                onEdit={setEditing}
                onAddTasks={setCreating}
              />
            )}
          </div>
          {backlog.data?.count === 0 &&
            (filtered ? (
              <EmptyState
                title={t("agile.workbench.no_matching_title")}
                action={
                  <Button variant="secondary" size="xl" onClick={() => show({ page: 1 })}>
                    {t("agile.workbench.clear_filters")}
                  </Button>
                }
              >
                {t("agile.workbench.no_matching_body")}
              </EmptyState>
            ) : (
              <EmptyState title={t("agile.backlog.empty_title")} action={newItem}>
                {t("agile.backlog.empty_body")}
              </EmptyState>
            ))}
          {items.length > 0 && (
            <p className="mt-2 text-12 text-secondary">
              {t("agile.workbench.items_count", { count: backlog.data?.count ?? 0 })}
              {canPlan && <span className="max-md:hidden"> · {t("agile.backlog.drag_hint")}</span>}
            </p>
          )}
          <Pager
            page={filters.page ?? 1}
            next={backlog.data?.next_page}
            onPage={(page) => show({ ...filters, page })}
          />
        </section>
        <aside aria-label={t("agile.workbench.sprints")} className="flex min-w-0 flex-col gap-3">
          <div className="flex min-h-9 items-center justify-between gap-2">
            <h2 className="text-14 font-medium text-primary">{t("agile.workbench.sprints")}</h2>
            {canPlan && <NewSprintButton projectId={projectId} />}
          </div>
          {cycles.error && !cycles.data && (
            <LoadFailed message={t("agile.backlog.sprints_failed")} onRetry={() => void cycles.mutate()} />
          )}
          {sprints.map((cycle) => (
            <RowDropZone
              key={cycle.id}
              projectId={projectId}
              listId={cycle.id}
              disabled={!canPlan}
              onDrop={(id) => void plan([id], cycle)}
              className="rounded-lg border border-subtle p-3.5"
            >
              <SprintSummary
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                cycle={cycle}
                canPlan={canPlan}
                onCapacity={(points) =>
                  action.run(() => agileService.setAvailability(workspaceSlug, projectId, cycle.id, points))
                }
              />
            </RowDropZone>
          ))}
          {cycles.data && sprints.length === 0 && (
            <p className="rounded-lg border border-dashed border-subtle p-4 text-13 leading-5 text-secondary">
              {t("agile.backlog.no_open_sprints")}
            </p>
          )}
        </aside>
      </div>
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
      {creating && (
        <CreateItemsDialog
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          action={action}
          parent={creating === "new" ? undefined : creating}
          onClose={() => setCreating(null)}
        />
      )}
    </AgilePage>
  );
});
