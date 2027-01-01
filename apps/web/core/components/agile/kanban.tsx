import { useTranslation } from "@incursion/i18n";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { draggable, dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { attachClosestEdge, extractClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge";
import { Ban, ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@incursion/utils";
import { ButtonAvatars } from "@/components/dropdowns/member/avatar";
import type { AgileConfiguration, AgileItem } from "@/services/agile.service";
import { EmptyState, StateLabel } from "./primitives";

type Props = {
  projectId: string;
  config: AgileConfiguration;
  items: AgileItem[];
  onEdit: (item: AgileItem) => void;
  onMove: (
    item: AgileItem,
    stateId: string,
    lane?: string,
    anchor?: { id: string; position: "before" | "after" }
  ) => void;
  groupBy?: "lane" | "parent";
  zoom: "compact" | "comfortable";
  busy: boolean;
};

function Card({
  item,
  projectId,
  onEdit,
  zoom,
  busy,
  onReorder,
  groupBy,
}: Pick<Props, "projectId" | "onEdit" | "zoom" | "busy" | "groupBy"> & {
  item: AgileItem;
  onReorder: (sourceId: string, anchor: AgileItem, position: "before" | "after") => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLElement>(null);
  const [edge, setEdge] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current || busy) return;
    const element = ref.current;
    return combine(
      draggable({
        element,
        getInitialData: () => ({ type: "agile-card", projectId, id: item.id, parentId: item.parent_id ?? "" }),
      }),
      dropTargetForElements({
        element,
        canDrop: ({ source }) =>
          source.data.type === "agile-card" &&
          source.data.projectId === projectId &&
          source.data.id !== item.id &&
          (groupBy !== "parent" || source.data.parentId === (item.parent_id ?? "")),
        getData: ({ input }) =>
          attachClosestEdge({ type: "agile-card-target" }, { element, input, allowedEdges: ["top", "bottom"] }),
        onDrag: ({ self }) => setEdge(extractClosestEdge(self.data)),
        onDragLeave: () => setEdge(null),
        onDrop: ({ source, self }) => {
          setEdge(null);
          onReorder(String(source.data.id), item, extractClosestEdge(self.data) === "bottom" ? "after" : "before");
        },
      })
    );
  }, [projectId, item, busy, onReorder, groupBy]);
  return (
    <article
      ref={ref}
      aria-label={`${item.identifier}: ${item.name}`}
      className={cn(
        "relative flex flex-col gap-2 rounded-lg border border-subtle bg-layer-2 p-3 text-13 hover:border-strong",
        !busy && "cursor-grab"
      )}
    >
      {edge && (
        <span
          aria-hidden
          className={cn("absolute inset-x-0 h-0.5 bg-accent-primary", edge === "top" ? "-top-1.5" : "-bottom-1.5")}
        />
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-12 text-tertiary tabular-nums">{item.identifier}</span>
        {item.blocked_note && <Ban className="size-3.5 text-danger-primary" aria-label={t("agile.kanban.blocked")} />}
      </div>
      <button
        type="button"
        onClick={() => onEdit(item)}
        className="cursor-pointer text-left leading-5 font-medium break-words text-primary hover:underline"
      >
        {item.name}
      </button>
      {zoom === "comfortable" && item.labels.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-12 text-secondary">
          {item.labels.map((label) => (
            <span key={label.id} className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ backgroundColor: label.color }} aria-hidden />
              {label.name}
            </span>
          ))}
        </div>
      )}
      {zoom === "comfortable" && item.blocked_note && (
        <p className="line-clamp-2 text-12 text-danger-primary">{item.blocked_note}</p>
      )}
      {(item.assignees.length > 0 || item.total_role_points) && (
        <footer className="flex items-center justify-between gap-2 text-12 text-secondary">
          {item.assignees.length > 0 ? (
            <ButtonAvatars showTooltip={false} userIds={item.assignees.map((person) => person.id)} />
          ) : (
            <span />
          )}
          {item.total_role_points && <span>{t("agile.backlog.points", { points: item.total_role_points })}</span>}
        </footer>
      )}
    </article>
  );
}

function Cell({
  projectId,
  stateId,
  lane,
  groupBy,
  items,
  onMove,
  children,
  busy,
}: Pick<Props, "projectId" | "groupBy" | "items" | "onMove" | "busy"> & {
  stateId: string;
  lane: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!ref.current || busy) return;
    return dropTargetForElements({
      element: ref.current,
      canDrop: ({ source }) =>
        source.data.type === "agile-card" &&
        source.data.projectId === projectId &&
        items.some((item) => item.id === source.data.id && (groupBy !== "parent" || (item.parent_id ?? "") === lane)),
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: ({ source, location }) => {
        setOver(false);
        if (location.current.dropTargets[0]?.data.type === "agile-card-target") return;
        const item = items.find((candidate) => candidate.id === source.data.id);
        if (item) onMove(item, stateId, groupBy === "parent" ? undefined : lane);
      },
    });
  }, [projectId, stateId, lane, groupBy, items, onMove, busy]);
  return (
    <div
      ref={ref}
      className={cn(
        "flex h-full min-h-24 flex-col gap-2.5 rounded-lg bg-layer-1 p-2",
        over && "ring-2 ring-accent-strong"
      )}
    >
      {children}
    </div>
  );
}

const BOARD_GRID = "grid w-full gap-2.5";

/** How many are in a column, and in red with a word when that is over the limit set for it. */
function Limit({ count, limit }: { count: number; limit?: number }) {
  const { t } = useTranslation();
  const over = !!limit && count > limit;
  return (
    <span className={cn("shrink-0 text-12 tabular-nums", over ? "font-medium text-danger-primary" : "text-secondary")}>
      {limit ? `${count} / ${limit}` : count}
      {over && ` ${t("agile.backlog.over_limit")}`}
    </span>
  );
}

export function AgileKanban({ projectId, config, items: source, onEdit, onMove, groupBy = "lane", zoom, busy }: Props) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const items = groupBy === "parent" ? source.filter((item) => item.kind === "task") : source;
  const parentGroups = new Map<string, { id: string; name: string }>();
  for (const item of items)
    parentGroups.set(item.parent_id ?? "", {
      id: item.parent_id ?? "",
      name: item.parent_identifier ? `${item.parent_identifier} · ${item.parent_name}` : t("agile.kanban.unparented"),
    });
  const lanes =
    groupBy === "parent" ? [...parentGroups.values()] : [{ id: "", name: t("agile.editor.no_lane") }, ...config.lanes];
  const states = config.states;
  const width = zoom === "compact" ? 180 : 230;
  const columns = { gridTemplateColumns: `repeat(${states.length}, minmax(${width}px, 1fr))` };
  if (!states.length)
    return <EmptyState title={t("agile.kanban.no_states_title")}>{t("agile.kanban.no_states_body")}</EmptyState>;
  if (!items.length)
    return (
      <EmptyState title={groupBy === "parent" ? t("agile.kanban.no_tasks_title") : t("agile.kanban.no_cards_title")}>
        {t("agile.kanban.no_cards_body")}
      </EmptyState>
    );
  return (
    <div
      className="overflow-x-auto pb-2"
      aria-label={groupBy === "parent" ? t("agile.kanban.taskboard_label") : t("agile.kanban.swimlanes_label")}
    >
      <div className={cn(BOARD_GRID, "mb-1")} style={columns}>
        {states.map((state) => (
          <div className="flex min-w-0 items-center justify-between gap-2 px-2 py-1.5" key={state.id}>
            <StateLabel name={state.name} color={state.color} />
            <Limit count={state.count} limit={config.wip_limits[state.id]} />
          </div>
        ))}
      </div>
      {lanes.map((lane) => {
        const laneItems = items.filter((item) =>
          groupBy === "parent" ? (item.parent_id ?? "") === lane.id : item.lane === lane.id
        );
        if (!laneItems.length && groupBy === "parent") return null;
        const closed = collapsed.includes(lane.id);
        return (
          <section key={lane.id}>
            <button
              type="button"
              className="sticky left-0 flex min-h-9 cursor-pointer items-center gap-1.5 text-13 font-medium text-primary"
              aria-expanded={!closed}
              onClick={() =>
                setCollapsed((previous) => (closed ? previous.filter((id) => id !== lane.id) : [...previous, lane.id]))
              }
            >
              {closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
              {lane.name}
              <span className="font-normal text-secondary">{laneItems.length}</span>
            </button>
            {!closed && (
              <div className={cn(BOARD_GRID, "mb-3")} style={columns}>
                {states.map((state) => {
                  const cards = laneItems.filter((item) => item.state_id === state.id);
                  const limit = config.wip_limits[`${lane.id || "_unassigned"}:${state.id}`];
                  const count = config.lane_counts[lane.id]?.[state.id] ?? 0;
                  return (
                    <section key={state.id} aria-label={`${lane.name}, ${state.name}`}>
                      <Cell
                        projectId={projectId}
                        stateId={state.id}
                        lane={lane.id}
                        groupBy={groupBy}
                        items={source}
                        onMove={onMove}
                        busy={busy}
                      >
                        {cards.map((item) => (
                          <Card
                            key={item.id}
                            item={item}
                            projectId={projectId}
                            onEdit={onEdit}
                            zoom={zoom}
                            busy={busy}
                            groupBy={groupBy}
                            onReorder={(sourceId, anchor, position) => {
                              const sourceItem = source.find((value) => value.id === sourceId);
                              if (sourceItem && anchor.state_id)
                                onMove(sourceItem, anchor.state_id, groupBy === "parent" ? undefined : anchor.lane, {
                                  id: anchor.id,
                                  position,
                                });
                            }}
                          />
                        ))}
                        {limit && groupBy === "lane" && (
                          <p className="px-1">
                            <Limit count={count} limit={limit} />
                          </p>
                        )}
                      </Cell>
                    </section>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
