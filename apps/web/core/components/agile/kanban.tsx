import { useTranslation } from "@plane/i18n";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { draggable, dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { attachClosestEdge, extractClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge";
import { Ban, ChevronDown, ChevronRight } from "lucide-react";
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
    <article className="qa-card" data-drop-edge={edge} ref={ref} aria-label={`${item.identifier}: ${item.name}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="qa-item-ref">{item.identifier}</span>
        {item.blocked_note && <Ban size={13} className="qa-blocked" aria-label={t("agile.kanban.blocked")} />}
      </div>
      <button type="button" disabled={busy} onClick={() => onEdit(item)}>
        {item.name}
      </button>
      {zoom === "comfortable" && item.labels.length > 0 && (
        <div className="qa-item-meta">
          {item.labels.map((label) => (
            <span key={label.id} className="qa-tag">
              <span className="qa-state-dot" style={{ backgroundColor: label.color }} />
              {label.name}
            </span>
          ))}
        </div>
      )}
      {zoom === "comfortable" && item.blocked_note && <p className="qa-item-meta qa-blocked">{item.blocked_note}</p>}
      <footer className="qa-card-footer">
        <div className="qa-people">
          {item.assignees.slice(0, 4).map((person) => (
            <span key={person.id} className="qa-avatar" title={person.name}>
              {person.name.slice(0, 2).toUpperCase()}
            </span>
          ))}
          {item.assignees.length === 0 && <span>{t("agile.kanban.unassigned")}</span>}
        </div>
        <span>{item.total_role_points ?? "—"} pts</span>
      </footer>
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
    <div ref={ref} className="qa-board-cell" data-over={over}>
      {children}
    </div>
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
    groupBy === "parent"
      ? [...parentGroups.values()]
      : [{ id: "", name: t("agile.workbench.unassigned_swimlane") }, ...config.lanes];
  const states = config.states;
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
      className="qa-board"
      aria-label={groupBy === "parent" ? t("agile.kanban.taskboard_label") : t("agile.kanban.swimlanes_label")}
      style={
        { "--qa-columns": states.length, "--qa-column-width": zoom === "compact" ? "232px" : "292px" } as CSSProperties
      }
    >
      <div className="qa-board-grid qa-board-head">
        {states.map((state) => (
          <div className="qa-column-title" style={{ borderTopColor: state.color || undefined }} key={state.id}>
            <StateLabel name={state.name} color={state.color} />
            <span className="text-xs text-secondary">
              {state.count}
              {config.wip_limits[state.id] ? ` / ${config.wip_limits[state.id]}` : ""}
            </span>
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
              className="qa-lane-heading"
              aria-expanded={!closed}
              onClick={() =>
                setCollapsed((previous) => (closed ? previous.filter((id) => id !== lane.id) : [...previous, lane.id]))
              }
            >
              {closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
              {lane.name}
              <span className="qa-count">{laneItems.length}</span>
            </button>
            {!closed && (
              <div className="qa-board-grid">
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
                        {limit && (
                          <p className={`text-xs mt-3 ${count > limit ? "qa-blocked" : "text-secondary"}`}>
                            WIP {count} / {limit}
                            {count > limit ? " · Limit exceeded" : ""}
                          </p>
                        )}
                        {!cards.length && <p className="text-xs p-3 text-secondary">{t("agile.kanban.drop_here")}</p>}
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
