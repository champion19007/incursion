// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { Plus } from "lucide-react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { CustomSelect } from "@incursion/ui";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration, AgileFilters, AgileItem } from "@/services/agile.service";
import { CreateItemsDialog, EditItemDialog } from "./item-dialogs";
import { AgileKanban } from "./kanban";
import { useAgileAction, useCanPlan } from "./planning-actions";
import { PlanningFilters } from "./planning-filters";
import { AgileHeading, AgilePage, ListLoading, LoadFailed, Pager } from "./primitives";

const select = "h-8 rounded-md border border-subtle px-2.5 text-13 font-medium text-primary";

type Props = { workspaceSlug: string; projectId: string; config: AgileConfiguration };

/** Work by state, one column each, in rows by swimlane or by the story tasks belong to. */
export const AgileBoard = observer(function AgileBoard({ workspaceSlug, projectId, config }: Props) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState<AgileFilters>({ page: 1 });
  const [cycle, setCycle] = useState("");
  const [groupBy, setGroupBy] = useState<"lane" | "parent">("lane");
  const [zoom, setZoom] = useState<"compact" | "comfortable">("comfortable");
  const [editing, setEditing] = useState<AgileItem | null>(null);
  const [creating, setCreating] = useState(false);
  const action = useAgileAction(workspaceSlug, projectId);
  const canPlan = useCanPlan(workspaceSlug, projectId);
  const asked: AgileFilters = { ...filters, cycle: cycle || undefined, order: "kanban" };
  const work = useSWR(
    ["agile-backlog", workspaceSlug, projectId, asked],
    () => agileService.backlog(workspaceSlug, projectId, asked),
    { keepPreviousData: true }
  );
  const cycles = useSWR(["agile-cycles", workspaceSlug, projectId, 1], () =>
    agileService.cycles(workspaceSlug, projectId)
  );
  const which = [
    { id: "", name: t("agile.workbench.all_work") },
    { id: "backlog", name: t("agile.backlog.not_in_sprint") },
    ...(cycles.data?.results ?? []),
  ];
  const rows = { lane: t("agile.backlog.rows_lane"), parent: t("agile.backlog.rows_parent") };
  const sizes = { comfortable: t("agile.workbench.comfortable"), compact: t("agile.workbench.compact") };
  return (
    <AgilePage>
      <AgileHeading title={t("agile.workbench.view_kanban")} description={t("agile.backlog.board_purpose")}>
        {canPlan && (
          <Button variant="primary" size="xl" prependIcon={<Plus />} onClick={() => setCreating(true)}>
            {t("agile.workbench.new_work_item")}
          </Button>
        )}
      </AgileHeading>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <PlanningFilters config={config} value={filters} onChange={setFilters} />
        <CustomSelect
          value={cycle}
          label={which.find((option) => option.id === cycle)?.name}
          onChange={(id: string) => {
            setCycle(id);
            setFilters({ ...filters, page: 1 });
          }}
          buttonClassName={select}
          maxHeight="lg"
        >
          {which.map((option) => (
            <CustomSelect.Option key={option.id} value={option.id}>
              {option.name}
            </CustomSelect.Option>
          ))}
        </CustomSelect>
        <CustomSelect value={groupBy} label={rows[groupBy]} onChange={setGroupBy} buttonClassName={select}>
          {(["lane", "parent"] as const).map((key) => (
            <CustomSelect.Option key={key} value={key}>
              {rows[key]}
            </CustomSelect.Option>
          ))}
        </CustomSelect>
        <CustomSelect value={zoom} label={sizes[zoom]} onChange={setZoom} buttonClassName={select}>
          {(["comfortable", "compact"] as const).map((key) => (
            <CustomSelect.Option key={key} value={key}>
              {sizes[key]}
            </CustomSelect.Option>
          ))}
        </CustomSelect>
      </div>
      {work.isLoading && !work.data && <ListLoading />}
      {work.error && !work.data && (
        <LoadFailed message={t("agile.workbench.could_not_load_items")} onRetry={() => void work.mutate()} />
      )}
      {work.data && (
        <AgileKanban
          projectId={projectId}
          config={config}
          items={work.data.results}
          groupBy={groupBy}
          zoom={zoom}
          busy={action.busy || !canPlan}
          onEdit={setEditing}
          onMove={(item, state_id, lane, anchor) =>
            void action.run(() =>
              agileService.move(workspaceSlug, projectId, item, {
                ...(anchor ? { anchor_id: anchor.id, position: anchor.position } : {}),
                ...(lane !== undefined ? { lane } : {}),
                state_id,
              })
            )
          }
        />
      )}
      <Pager page={filters.page ?? 1} next={work.data?.next_page} onPage={(page) => setFilters({ ...filters, page })} />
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
          onClose={() => setCreating(false)}
        />
      )}
    </AgilePage>
  );
});
