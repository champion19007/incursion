// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useTranslation } from "@incursion/i18n";
import { cn } from "@incursion/utils";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration, AgileItem } from "@/services/agile.service";
import { IssueService } from "@/services/issue";
import { savePoints } from "./planning-actions";
import type { useAgileAction } from "./planning-actions";
import { PlanningRow, ROW_GRID } from "./planning-row";
import type { TRowPlace } from "./planning-row";

const issueService = new IssueService();

type Props = {
  workspaceSlug: string;
  projectId: string;
  /** A sprint's id, or "backlog". */
  listId: string;
  items: AgileItem[];
  config: AgileConfiguration;
  canPlan: boolean;
  action: ReturnType<typeof useAgileAction>;
  selected: string[];
  onSelect: (selected: string[]) => void;
  onEdit: (item: AgileItem) => void;
  onAddTasks: (item: AgileItem) => void;
};

/** Work items one per line, tasks under their story, in an order people set by dragging. */
export function PlanningList(props: Props) {
  const { workspaceSlug, projectId, listId, items, config, canPlan, action, selected, onSelect } = props;
  const { t } = useTranslation();
  const { setPeekIssue } = useIssueDetail();
  const { busy, run } = action;
  const order = listId === "backlog" ? "backlog" : "sprint";
  const shown = new Set(items.map((item) => item.id));
  const isNested = (item: AgileItem) => !!item.parent_id && shown.has(item.parent_id);
  const chosen = items.filter((item) => selected.includes(item.id));

  const place = async (itemId: string, { anchorId, position }: TRowPlace) =>
    agileService.reorder(workspaceSlug, projectId, itemId, anchorId, position, order);

  // From another list, it joins this one first and then takes its place.
  const drop = (sourceId: string, sourceList: string, at: TRowPlace) =>
    void run(async () => {
      if (sourceList !== listId)
        await agileService.assign(workspaceSlug, projectId, [sourceId], listId === "backlog" ? null : listId, true);
      await place(sourceId, at);
    });

  return (
    <div>
      <div
        className={cn(
          "h-9 border-b border-subtle bg-layer-1 px-4 text-12 font-medium text-secondary max-md:hidden",
          ROW_GRID
        )}
      >
        <input
          type="checkbox"
          aria-label={t("agile.workbench.select_all")}
          className="size-3.5 cursor-pointer accent-(--bg-accent-primary)"
          checked={chosen.length === items.length}
          disabled={!canPlan}
          onChange={(event) =>
            onSelect([
              ...selected.filter((id) => !shown.has(id)),
              ...(event.target.checked ? items.map((item) => item.id) : []),
            ])
          }
        />
        <span>{t("agile.workbench.col_work_item")}</span>
        <span className="px-1.5">{t("agile.workbench.col_status")}</span>
        <span className="px-1.5 text-right">{t("agile.workbench.col_points")}</span>
        <span className="text-right">{t("agile.backlog.col_owners")}</span>
        <span />
      </div>
      <ul>
        {items.map((item) => {
          const nested = isNested(item);
          const siblings = items.filter((other) => (nested ? other.parent_id === item.parent_id : !isNested(other)));
          const index = siblings.indexOf(item);
          const above = siblings[index - 1];
          const below = siblings[index + 1];
          return (
            <PlanningRow
              key={item.id}
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              listId={listId}
              item={item}
              config={config}
              canPlan={canPlan}
              busy={busy}
              nested={nested}
              selected={selected.includes(item.id)}
              onSelect={(on) => onSelect(on ? [...selected, item.id] : selected.filter((id) => id !== item.id))}
              onOpen={() => setPeekIssue({ workspaceSlug, projectId, issueId: item.id })}
              onEdit={() => props.onEdit(item)}
              onAddTasks={() => props.onAddTasks(item)}
              onArchive={() =>
                void run(
                  () => agileService.move(workspaceSlug, projectId, item, { archive: true }),
                  t("agile.workbench.item_archived", { identifier: item.identifier })
                )
              }
              onState={(state_id) => void run(() => agileService.move(workspaceSlug, projectId, item, { state_id }))}
              onPoints={(points) => run(() => savePoints(workspaceSlug, projectId, item, points))}
              onEstimate={(estimate_point) =>
                void run(() => issueService.patchIssue(workspaceSlug, projectId, item.id, { estimate_point }))
              }
              onDrop={drop}
              onUp={
                canPlan && above
                  ? () => void run(() => place(item.id, { anchorId: above.id, position: "before" }))
                  : undefined
              }
              onDown={
                canPlan && below
                  ? () => void run(() => place(item.id, { anchorId: below.id, position: "after" }))
                  : undefined
              }
              onToBacklog={
                canPlan && listId !== "backlog"
                  ? () =>
                      void run(
                        () => agileService.assign(workspaceSlug, projectId, [item.id], null, true),
                        t("agile.backlog.moved_to_backlog", { identifier: item.identifier })
                      )
                  : undefined
              }
            />
          );
        })}
      </ul>
    </div>
  );
}
