// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The Status page: people across workflow states, as Swimlanes (a
// row per person, cards in state columns), Columns (a column per person, stacked by state) or
// Compact (a row per person, one small mark per story).

import { useMemo, useState } from "react";
import { format } from "date-fns";
import { Link } from "react-router";
import useSWR from "swr";
import {
  Bug,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  Flag,
  Grid2x2,
  Layers,
  Rows3,
  Sparkles,
  Tag,
  Columns3,
  Wrench,
} from "lucide-react";
import { Button } from "@incursion/propel/button";
import { cn, renderFormattedDate } from "@incursion/utils";
import { saveFile } from "@/components/agile/download-csv";
import { AgileHeading, AgilePage, EmptyState, ListLoading, LoadFailed } from "@/components/agile/primitives";
import { ChecklistFilter } from "@/components/common/checklist-filter";
import { ToolbarSelect, ToolbarViews } from "@/components/common/labelled-control";
import { csvCell } from "@/edge/personal-routes";
import { agileService } from "@/services/agile.service";
import {
  cardColor,
  EMPTY_STATUS_FILTER,
  filterStatusItems,
  statusCsvRows,
  statusLanes,
  workflowColumns,
  type TCardColor,
  type TStatusItem,
  type TStoryType,
} from "./status-data";

type TView = "swimlanes" | "columns" | "compact";
const VIEWS: { key: TView; label: string; icon: typeof Rows3 }[] = [
  { key: "swimlanes", label: "Swimlanes", icon: Rows3 },
  { key: "columns", label: "Columns", icon: Columns3 },
  { key: "compact", label: "Compact", icon: Grid2x2 },
];
const TYPES: { id: TStoryType; name: string }[] = [
  { id: "feature", name: "Feature" },
  { id: "bug", name: "Bug" },
  { id: "chore", name: "Chore" },
];
const COLORS: { value: TCardColor; label: string }[] = [
  { value: "type", label: "Story type" },
  { value: "team", label: "Project" },
  { value: "priority", label: "Priority" },
];
const PRIORITIES = ["urgent", "high", "medium", "low", "none"].map((id) => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
}));

function TypeIcon({ type, color }: { type: TStoryType; color?: string }) {
  const Icon = type === "bug" ? Bug : type === "chore" ? Wrench : Sparkles;
  return <Icon className="size-3.5 shrink-0" style={{ color }} aria-label={type} />;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("") || "?";

function Person({ name }: { name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-11 font-semibold text-accent-primary">
        {initials(name)}
      </span>
      <span className="truncate text-14 font-medium text-primary">{name}</span>
    </span>
  );
}

/** With projectId (a project's Agile planning), only that project's stories, in its own workflow to start. */
export function StatusPage({ workspaceSlug, projectId }: { workspaceSlug: string; projectId?: string }) {
  const [filter, setFilter] = useState({ ...EMPTY_STATUS_FILTER, workflow: projectId ?? "standard" });
  const [onlyWithStories, setOnlyWithStories] = useState(false);
  const [color, setColor] = useState<TCardColor>("type");
  const [view, setView] = useState<TView>("swimlanes");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const { data, error, mutate } = useSWR(["workspace-status", workspaceSlug], () =>
    agileService.workspaceStatus(workspaceSlug)
  );
  const names = useMemo(
    () => ({
      members: new Map(data?.members.map((m) => [m.id, m.name])),
      projects: new Map(data?.projects.map((p) => [p.id, p.name])),
      epics: new Map(data?.epics.map((e) => [e.id, e.name])),
    }),
    [data]
  );
  const projectIds = useMemo(() => data?.projects.map((project) => project.id) ?? [], [data]);
  const allColumns = useMemo(() => workflowColumns(filter.workflow, data?.states ?? []), [filter.workflow, data]);
  const columns =
    filter.columns.length === 0 ? allColumns : allColumns.filter((column) => filter.columns.includes(column.key));
  const items = useMemo(
    () =>
      filterStatusItems(
        (data?.items ?? []).filter((item) => !projectId || item.project_id === projectId),
        filter,
        allColumns
      ),
    [data, filter, allColumns, projectId]
  );
  const lanes = useMemo(() => statusLanes(items, data?.members ?? [], onlyWithStories), [items, data, onlyWithStories]);

  const exportCsv = () => {
    const rows = statusCsvRows(items, names);
    saveFile(new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv" }), "status.csv");
  };
  const toggleLane = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed(next);
  };

  // oxlint-disable-next-line react/purity -- today's date, read again on every draw
  const today = format(new Date(), "yyyy-MM-dd");
  const card = (item: TStatusItem) => {
    const overdue = item.target_date !== null && item.state_group !== "completed" && item.target_date < today;
    const edge = cardColor(item, color, projectIds);
    return (
      <Link
        key={item.id}
        to={`/${workspaceSlug}/browse/${item.key}/`}
        className="flex flex-col gap-2 rounded-lg border border-l-[3px] border-subtle bg-surface-1 p-3 hover:shadow-raised-100 dark:bg-layer-2"
        style={{ borderLeftColor: edge }}
      >
        {item.epic_ids.length > 0 && (
          <span className="truncate text-12 text-tertiary">{names.epics.get(item.epic_ids[0]!)}</span>
        )}
        <span className="text-13 font-medium break-words text-primary">
          {item.subtasks_total > 0 && (
            <span className="mr-1 text-12 text-accent-primary">
              {item.subtasks_done}/{item.subtasks_total}
            </span>
          )}
          {item.name}
        </span>
        {item.target_date && (
          <span
            className={cn(
              "inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-0.5 text-12",
              overdue ? "bg-danger-primary text-on-color" : "bg-layer-2 text-secondary"
            )}
          >
            <Calendar className="size-3" />
            {renderFormattedDate(item.target_date, "MMM dd")}
          </span>
        )}
        <span className="flex items-center justify-between gap-2 text-12 text-secondary">
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            <TypeIcon type={item.type} color={edge} />
            {item.key}
          </span>
          {!projectId && (
            <span className="truncate text-tertiary" title={names.projects.get(item.project_id)}>
              {names.projects.get(item.project_id)}
            </span>
          )}
        </span>
      </Link>
    );
  };

  return (
    <AgilePage>
      <AgileHeading
        title="Status"
        description={
          projectId
            ? "Who is working on what in this project, by state."
            : "Who is working on what, across every project."
        }
      >
        <Button
          variant="secondary"
          size="xl"
          prependIcon={<Download />}
          onClick={exportCsv}
          disabled={items.length === 0}
        >
          Download CSV
        </Button>
      </AgileHeading>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ToolbarSelect
            label="Workflow"
            value={filter.workflow}
            options={[
              { value: "standard", label: "Standard" },
              ...(data?.projects ?? [])
                .filter((project) => !projectId || project.id === projectId)
                .map((project) => ({ value: project.id, label: project.name })),
            ]}
            onChange={(workflow) => setFilter({ ...filter, workflow, columns: [] })}
          />
          <ChecklistFilter
            label="Epics"
            icon={<Flag className="size-3.5" />}
            options={data?.epics ?? []}
            selected={filter.epics}
            onChange={(epics) => setFilter({ ...filter, epics })}
          />
          <ChecklistFilter
            label="States"
            icon={<Layers className="size-3.5" />}
            options={allColumns.map((column) => ({ id: column.key, name: column.label }))}
            selected={filter.columns}
            onChange={(next) => setFilter({ ...filter, columns: next })}
          />
          <ChecklistFilter
            label="Labels"
            icon={<Tag className="size-3.5" />}
            options={data?.labels ?? []}
            selected={filter.labels}
            onChange={(labels) => setFilter({ ...filter, labels })}
          />
          <ChecklistFilter
            label="Fields"
            options={[
              ...TYPES.map((type) => ({ id: `type:${type.id}`, name: type.name })),
              ...PRIORITIES.map((priority) => ({ id: `priority:${priority.id}`, name: `Priority: ${priority.name}` })),
            ]}
            selected={[
              ...filter.types.map((type) => `type:${type}`),
              ...filter.priorities.map((priority) => `priority:${priority}`),
            ]}
            onChange={(next) =>
              setFilter({
                ...filter,
                types: next.filter((id) => id.startsWith("type:")).map((id) => id.slice(5)),
                priorities: next.filter((id) => id.startsWith("priority:")).map((id) => id.slice(9)),
              })
            }
          />
          <label className="flex h-8 cursor-pointer items-center gap-2 px-1 text-13 text-secondary hover:text-primary">
            <input
              type="checkbox"
              checked={onlyWithStories}
              onChange={(event) => setOnlyWithStories(event.target.checked)}
              className="accent-(--bg-accent-primary)"
            />
            Hide people without work
          </label>
        </div>
        <div className="flex items-center gap-2">
          <ToolbarSelect label="Colour" value={color} options={COLORS} onChange={setColor} />
          <ToolbarViews views={VIEWS} value={view} onChange={setView} />
        </div>
      </div>

      {error && !data && <LoadFailed message="Status could not be loaded." onRetry={() => void mutate()} />}
      {!data && !error && <ListLoading />}
      {data && lanes.length === 0 && (
        <EmptyState
          title="No matching work"
          action={
            <Button
              variant="secondary"
              size="xl"
              onClick={() => {
                setFilter({ ...EMPTY_STATUS_FILTER, workflow: filter.workflow });
                setOnlyWithStories(false);
              }}
            >
              Clear filters
            </Button>
          }
        >
          Nothing matches these filters.
        </EmptyState>
      )}

      {data && lanes.length > 0 && view === "swimlanes" && (
        <div className="flex flex-col gap-3 overflow-x-auto">
          {lanes.map((lane) => (
            <section key={lane.id} className="flex min-w-max rounded-lg border border-subtle">
              <div className="flex w-56 shrink-0 items-start justify-between gap-2 border-r border-subtle p-3">
                <button type="button" className="flex min-w-0 items-center gap-1" onClick={() => toggleLane(lane.id)}>
                  {collapsed.has(lane.id) ? (
                    <ChevronRight className="size-4 text-tertiary" />
                  ) : (
                    <ChevronDown className="size-4 text-tertiary" />
                  )}
                  <Person name={lane.name} />
                </button>
                <span className="rounded-sm bg-layer-2 px-1.5 text-12 text-secondary">{lane.items.length}</span>
              </div>
              {columns.map((column) => {
                const list = lane.items.filter(column.matches);
                return (
                  <div key={column.key} className="flex w-64 shrink-0 flex-col gap-2 p-3">
                    <span className="flex items-center justify-between text-13 font-medium text-primary">
                      {column.label}
                      {list.length > 0 && (
                        <span className="rounded-sm bg-layer-2 px-1.5 text-12 text-secondary">{list.length}</span>
                      )}
                    </span>
                    {!collapsed.has(lane.id) && list.map(card)}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}

      {data && lanes.length > 0 && view === "columns" && (
        <div className="flex items-start gap-3 overflow-x-auto">
          {lanes.map((lane) => (
            <section key={lane.id} className="flex w-72 shrink-0 flex-col gap-3 rounded-lg border border-subtle p-3">
              <span className="flex items-center justify-between gap-2">
                <Person name={lane.name} />
                <span className="rounded-sm bg-layer-2 px-1.5 text-12 text-secondary">{lane.items.length}</span>
              </span>
              {/* Done at the top: the column reads from finished work down to what is waiting. */}
              {/* A copy, so reversing in place is fine (no toReversed in web code). */}
              {/* oxlint-disable-next-line unicorn/no-array-reverse */}
              {[...columns].reverse().map((column) => {
                const list = lane.items.filter(column.matches);
                return (
                  <div key={column.key} className="flex flex-col gap-2">
                    <span className="flex items-center justify-between text-13 font-medium text-primary">
                      {column.label}
                      {list.length > 0 && (
                        <span className="rounded-sm bg-layer-2 px-1.5 text-12 text-secondary">{list.length}</span>
                      )}
                    </span>
                    {list.map(card)}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}

      {data && lanes.length > 0 && view === "compact" && (
        <div className="overflow-x-auto">
          <table className="min-w-max border-collapse rounded-lg border border-subtle text-13">
            <tbody>
              {lanes.map((lane) => (
                <tr key={lane.id} className="border-b border-subtle">
                  <th className="font-normal w-56 border-r border-subtle p-3 text-left">
                    <span className="flex items-center justify-between gap-2">
                      <Person name={lane.name} />
                      <span className="rounded-sm bg-layer-2 px-1.5 text-12 text-secondary">{lane.items.length}</span>
                    </span>
                  </th>
                  {columns.map((column) => {
                    const list = lane.items.filter(column.matches);
                    return (
                      <td key={column.key} className="w-48 border-r border-subtle p-3 align-top">
                        <span className="flex items-center justify-between font-medium text-primary">
                          {column.label}
                          {list.length > 0 && (
                            <span className="rounded-sm bg-layer-2 px-1.5 text-12 text-secondary">{list.length}</span>
                          )}
                        </span>
                        <span className="mt-1.5 flex flex-wrap gap-1">
                          {list.map((item) => (
                            <Link
                              key={item.id}
                              to={`/${workspaceSlug}/browse/${item.key}/`}
                              title={`${item.key} ${item.name}`}
                              className="inline-flex size-6 items-center justify-center rounded-md bg-layer-2 hover:bg-layer-1-hover"
                            >
                              <TypeIcon type={item.type} color={cardColor(item, color, projectIds)} />
                            </Link>
                          ))}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AgilePage>
  );
}
