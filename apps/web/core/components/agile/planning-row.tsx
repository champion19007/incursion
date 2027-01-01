// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { draggable, dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { attachClosestEdge, extractClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge";
import { Ban, GripVertical } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { Popover } from "@incursion/propel/popover";
import { CustomMenu } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { EstimateDropdown } from "@/components/dropdowns/estimate";
import { StateDropdown } from "@/components/dropdowns/state/dropdown";
import { ButtonAvatars } from "@/components/dropdowns/member/avatar";
import { useProjectEstimates } from "@/hooks/store/estimates";
import type { AgileConfiguration, AgileItem } from "@/services/agile.service";
import { useAgileLabels } from "./labels";

/** Where a dragged row was let go: beside another row, or anywhere on a sprint. */
export type TRowPlace = { anchorId: string; position: "before" | "after" };
export const ROW_TYPE = "agile-row";

/** The columns every planning list shares, so headers and rows line up. */
export const ROW_GRID =
  "grid grid-cols-[20px_minmax(0,1fr)_28px_44px_28px] items-center gap-x-2 md:grid-cols-[20px_minmax(0,1fr)_132px_56px_64px_28px] md:gap-x-3";

type Props = {
  workspaceSlug: string;
  projectId: string;
  /** The list the row is in: a sprint's id, or "backlog". */
  listId: string;
  item: AgileItem;
  config: AgileConfiguration;
  canPlan: boolean;
  busy: boolean;
  nested: boolean;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onOpen: () => void;
  onEdit: () => void;
  onAddTasks: () => void;
  onArchive: () => void;
  onState: (stateId: string) => void;
  onPoints: (points: Record<string, string | null>) => Promise<boolean>;
  onEstimate: (estimatePointId: string | null) => void;
  onDrop: (sourceId: string, sourceList: string, place: TRowPlace) => void;
  /** Move within the list with the keyboard; missing at either end. */
  onUp?: () => void;
  onDown?: () => void;
  onToBacklog?: () => void;
};

export const PlanningRow = observer(function PlanningRow(props: Props) {
  const { workspaceSlug, projectId, listId, item, config, canPlan, busy, nested, selected, onDrop } = props;
  const { t } = useTranslation();
  const { kinds } = useAgileLabels();
  const ref = useRef<HTMLLIElement>(null);
  const [edge, setEdge] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // The drop handler changes with every render; the drag listeners are set up once per item.
  const drop = useRef(onDrop);
  drop.current = onDrop;
  const parentKey = nested ? item.parent_id : null;

  useEffect(() => {
    const element = ref.current;
    if (!element || !canPlan) return;
    return combine(
      draggable({
        element,
        getInitialData: () => ({ type: ROW_TYPE, projectId, id: item.id, listId, parentKey }),
        onDragStart: () => setDragging(true),
        onDrop: () => setDragging(false),
      }),
      dropTargetForElements({
        element,
        // A task keeps to its own story's tasks; a story goes between stories.
        canDrop: ({ source }) =>
          source.data.type === ROW_TYPE &&
          source.data.projectId === projectId &&
          source.data.id !== item.id &&
          source.data.parentKey === parentKey,
        getData: ({ input }) => attachClosestEdge({}, { element, input, allowedEdges: ["top", "bottom"] }),
        onDrag: ({ self }) => setEdge(extractClosestEdge(self.data)),
        onDragLeave: () => setEdge(null),
        onDrop: ({ source, self }) => {
          setEdge(null);
          drop.current(String(source.data.id), String(source.data.listId), {
            anchorId: item.id,
            position: extractClosestEdge(self.data) === "bottom" ? "after" : "before",
          });
        },
      })
    );
  }, [canPlan, projectId, listId, item.id, parentKey]);

  const allowed = config.workflows[item.kind];
  return (
    <li
      ref={ref}
      className={cn(
        "group/row relative min-h-11 border-b border-subtle px-4 last:border-b-0 hover:bg-layer-transparent-hover",
        ROW_GRID,
        { "bg-layer-transparent-active": selected, "opacity-40": dragging }
      )}
    >
      {edge && (
        <span
          aria-hidden
          className={cn("absolute inset-x-0 h-0.5 bg-accent-primary", edge === "top" ? "-top-px" : "-bottom-px")}
        />
      )}
      {canPlan && (
        <GripVertical
          aria-hidden
          className="absolute top-1/2 left-0.5 size-3.5 -translate-y-1/2 cursor-grab text-placeholder opacity-0 group-hover/row:opacity-100 max-md:hidden"
        />
      )}
      <input
        type="checkbox"
        disabled={!canPlan}
        aria-label={t("agile.workbench.select_item", { identifier: item.identifier })}
        checked={selected}
        onChange={(event) => props.onSelect(event.target.checked)}
        className="size-3.5 cursor-pointer accent-(--bg-accent-primary)"
      />
      <div className={cn("flex min-w-0 items-center gap-2 py-2", nested && "pl-6")}>
        <span className="shrink-0 text-12 text-tertiary tabular-nums max-md:hidden">{item.identifier}</span>
        <button type="button" onClick={props.onOpen} className="min-w-0 cursor-pointer text-left hover:underline">
          <span className="line-clamp-2 text-13 text-primary md:line-clamp-1">{item.name}</span>
        </button>
        {(item.kind === "issue" || item.kind === "epic" || (item.kind === "task" && !nested)) && (
          <span className="shrink-0 rounded-sm bg-layer-3 px-1.5 py-0.5 text-11 text-secondary">
            {kinds[item.kind]}
          </span>
        )}
        {item.blocked_note && (
          <span
            title={item.blocked_note}
            className="inline-flex shrink-0 items-center gap-1 text-12 font-medium text-danger-primary"
          >
            <Ban className="size-3" aria-hidden />
            <span className="max-md:sr-only">{t("agile.workbench.blocked")}</span>
          </span>
        )}
        {item.labels.slice(0, 2).map((label) => (
          <span
            key={label.id}
            className="inline-flex shrink-0 items-center gap-1.5 text-12 text-secondary max-lg:hidden"
          >
            <span className="size-2 rounded-full" style={{ backgroundColor: label.color }} aria-hidden />
            {label.name}
          </span>
        ))}
      </div>
      <div className="min-w-0">
        <StateDropdown
          projectId={projectId}
          stateIds={allowed?.length ? allowed : config.states.map((state) => state.id)}
          value={item.state_id}
          onChange={props.onState}
          disabled={!canPlan || busy}
          buttonVariant="transparent-with-text"
          buttonClassName="px-1.5 text-12 max-md:[&_span.truncate]:hidden"
          showTooltip
        />
      </div>
      <PointsCell
        workspaceSlug={workspaceSlug}
        projectId={projectId}
        item={item}
        config={config}
        disabled={!canPlan || item.kind === "epic"}
        onSave={props.onPoints}
        onEstimate={props.onEstimate}
      />
      <div className="flex justify-end max-md:hidden">
        {item.assignees.length > 0 && (
          <ButtonAvatars showTooltip={false} userIds={item.assignees.map((person) => person.id)} />
        )}
      </div>
      <CustomMenu
        ellipsis
        ariaLabel={t("agile.workbench.actions_for", { identifier: item.identifier })}
        placement="bottom-end"
        closeOnSelect
      >
        {canPlan && (
          <CustomMenu.MenuItem onClick={props.onEdit}>{t("agile.workbench.edit_properties")}</CustomMenu.MenuItem>
        )}
        <CustomMenu.MenuItem>
          <Link to={`/${workspaceSlug}/browse/${item.identifier}/`}>{t("agile.workbench.open_full")}</Link>
        </CustomMenu.MenuItem>
        {canPlan && item.kind !== "task" && (
          <CustomMenu.MenuItem onClick={props.onAddTasks}>{t("agile.workbench.add_child_tasks")}</CustomMenu.MenuItem>
        )}
        {props.onUp && <CustomMenu.MenuItem onClick={props.onUp}>{t("agile.workbench.move_up")}</CustomMenu.MenuItem>}
        {props.onDown && (
          <CustomMenu.MenuItem onClick={props.onDown}>{t("agile.workbench.move_down")}</CustomMenu.MenuItem>
        )}
        {props.onToBacklog && (
          <CustomMenu.MenuItem onClick={props.onToBacklog}>{t("agile.backlog.move_to_backlog")}</CustomMenu.MenuItem>
        )}
        {canPlan && <CustomMenu.MenuItem onClick={props.onArchive}>{t("agile.workbench.archive")}</CustomMenu.MenuItem>}
      </CustomMenu>
    </li>
  );
});

/**
 * The total points; pressing it opens one field per estimation role. A project that has estimates
 * switched on and no roles picks the work item's own estimate here instead.
 */
const PointsCell = observer(function PointsCell({
  workspaceSlug,
  projectId,
  item,
  config,
  disabled,
  onSave,
  onEstimate,
}: Pick<Props, "workspaceSlug" | "projectId" | "item" | "config"> & {
  disabled: boolean;
  onSave: Props["onPoints"];
  onEstimate: Props["onEstimate"];
}) {
  const { t } = useTranslation();
  const { areEstimateEnabledByProjectId } = useProjectEstimates();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const total = item.total_role_points;
  if (disabled) return <span className="px-1.5 text-right text-13 text-secondary tabular-nums">{total ?? "–"}</span>;
  if (config.estimation_roles.length === 0 && areEstimateEnabledByProjectId(projectId))
    return (
      <EstimateDropdown
        projectId={projectId}
        value={item.estimate_point}
        onChange={(value) => onEstimate(value ?? null)}
        buttonVariant="transparent-with-text"
        buttonContainerClassName="ml-auto"
        buttonClassName="h-7 px-1.5 text-13 tabular-nums"
        placeholder="–"
        hideIcon
      />
    );

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const points = Object.fromEntries(
      config.estimation_roles.map((role) => [role.id, String(form.get(role.id) ?? "").trim() || null])
    );
    setSaving(true);
    if (await onSave(points)) setOpen(false);
    setSaving(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Button
        aria-label={t("agile.backlog.points_for", { identifier: item.identifier })}
        className="h-7 cursor-pointer rounded-sm px-1.5 text-right text-13 text-primary tabular-nums hover:bg-layer-3"
      >
        {total ?? <span className="text-placeholder">–</span>}
      </Popover.Button>
      <Popover.Panel
        side="bottom"
        align="end"
        positionerClassName="z-30"
        className="w-64 rounded-lg border border-subtle bg-surface-1 p-3 shadow-raised-200 outline-none"
      >
        {config.estimation_roles.length === 0 ? (
          <div className="flex flex-col gap-2 text-13">
            <p className="font-medium text-primary">{t("agile.backlog.no_roles_title")}</p>
            <p className="text-secondary">{t("agile.backlog.no_roles_body")}</p>
            {config.can_configure && (
              <Link
                to={`/${workspaceSlug}/projects/${projectId}/agile/?view=settings`}
                className="font-medium text-primary underline"
              >
                {t("agile.workbench.agile_settings")}
              </Link>
            )}
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-2.5">
            {config.estimation_roles.map((role) => (
              <label key={role.id} className="flex items-center justify-between gap-3 text-13 text-primary">
                <span className="truncate">{role.name}</span>
                <input
                  name={role.id}
                  type="number"
                  min="0"
                  max="10000"
                  step="0.01"
                  defaultValue={item.role_points[role.id] ?? ""}
                  className="h-8 w-20 rounded-md border border-subtle bg-layer-1 px-2 text-right text-13 tabular-nums focus-visible:border-accent-strong focus-visible:outline-none"
                />
              </label>
            ))}
            <Button type="submit" variant="primary" size="lg" loading={saving} className="self-end">
              {t("agile.backlog.save_points")}
            </Button>
          </form>
        )}
      </Popover.Panel>
    </Popover>
  );
});
