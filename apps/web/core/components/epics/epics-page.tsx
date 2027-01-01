// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The Epics page: Kanban (To Do / In Progress / Done), Column
// (Unstarted / Started / Done, paged, each can be expanded) and Table, with one filter row.

import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import useSWR from "swr";
import {
  Calendar,
  Columns3,
  FileText,
  Flag,
  History,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Plus,
  Rows3,
  SignalHigh,
  Tag,
  User,
  Users,
} from "lucide-react";
import { Button } from "@incursion/propel/button";
import { calculateTimeAgo, cn, renderFormattedDate } from "@incursion/utils";
import {
  AgileDialog,
  AgileHeading,
  AgilePage,
  EmptyState,
  ListLoading,
  LoadFailed,
  agileField,
  agileInput,
} from "@/components/agile/primitives";
import { ChecklistFilter } from "@/components/common/checklist-filter";
import { DisplayColumnsMenu, useDisplayColumns, type TDisplayColumn } from "@/components/common/display-columns";
import { ToolbarSearch, ToolbarSelect, ToolbarViews } from "@/components/common/labelled-control";
import { planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import {
  EMPTY_EPIC_FILTER,
  EPIC_COLUMNS,
  epicColumn,
  epicProgress,
  filterEpics,
  groupEpics,
  pageOf,
  type TEpic,
  type TEpicColumn,
  type TEpicGroupBy,
  type TEpicsResponse,
} from "./epics-data";

type TView = "table" | "column" | "kanban";
const VIEWS: { key: TView; label: string; icon: typeof Rows3 }[] = [
  { key: "table", label: "Table view", icon: Rows3 },
  { key: "column", label: "Column view", icon: Columns3 },
  { key: "kanban", label: "Kanban view", icon: LayoutGrid },
];
const GROUPS: { value: TEpicGroupBy; label: string }[] = [
  { value: "none", label: "None" },
  { value: "state", label: "State" },
  { value: "team", label: "Project" },
  { value: "owner", label: "Owner" },
];
const COLUMN_PAGE = 10;

type TEpicColumnKey =
  | "id"
  | "name"
  | "stories"
  | "points"
  | "teams"
  | "owners"
  | "state"
  | "progress"
  | "start"
  | "target"
  | "updated";
/** The table's columns, in order; Start, Target and Last updated are off until someone turns them on. */
const TABLE_COLUMNS: TDisplayColumn<TEpicColumnKey>[] = [
  { key: "id", label: "ID", shown: true },
  { key: "name", label: "Name", locked: true },
  { key: "stories", label: "Stories", shown: true },
  { key: "points", label: "Points", shown: true },
  { key: "teams", label: "Project", shown: true },
  { key: "owners", label: "Owners", shown: true },
  { key: "state", label: "State", shown: true },
  { key: "progress", label: "Progress", shown: true },
  { key: "start", label: "Start" },
  { key: "target", label: "Target" },
  { key: "updated", label: "Last updated" },
];
const RIGHT_ALIGNED = new Set<TEpicColumnKey>(["stories", "points"]);
const date = (value: string | null) => (value ? renderFormattedDate(value) : "–");

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("") || "?";

function Owners({ ids, names }: { ids: string[]; names: Map<string, string> }) {
  if (ids.length === 0) return <span className="shrink-0 text-12 text-tertiary">No owner</span>;
  return (
    <span className="flex shrink-0 -space-x-1">
      {ids.slice(0, 3).map((id) => {
        const name = names.get(id) ?? "Former member";
        return (
          <span
            key={id}
            title={name}
            className="border-surface-1 inline-flex size-6 items-center justify-center rounded-full border bg-accent-subtle text-11 font-semibold text-accent-primary"
          >
            {initials(name)}
          </span>
        );
      })}
    </span>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  return (
    <span className="block h-1.5 w-full max-w-56 overflow-hidden rounded-full bg-layer-2" aria-hidden>
      <span className="block h-full rounded-full bg-success-primary" style={{ width: `${percent}%` }} />
    </span>
  );
}

function Chip({ icon, children, title }: { icon: React.ReactNode; children: React.ReactNode; title: string }) {
  return (
    <span
      title={title}
      className="inline-flex items-center gap-1 rounded-md bg-layer-2 px-1.5 py-0.5 text-12 text-secondary"
    >
      {icon}
      {children}
    </span>
  );
}

function EpicCard({
  epic,
  slug,
  names,
  teams,
  showState,
}: {
  epic: TEpic;
  slug: string;
  names: Map<string, string>;
  teams: Map<string, string>;
  showState: boolean;
}) {
  return (
    <Link
      to={`/${slug}/browse/${epic.key}/`}
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface-1 p-4 hover:border-strong hover:shadow-raised-100 dark:bg-layer-2"
    >
      <span className="text-14 font-medium break-words text-primary">{epic.name}</span>
      <ProgressBar percent={epicProgress(epic)} />
      <span className="flex flex-wrap gap-1.5">
        {showState && (
          <Chip icon={<Flag className="size-3" />} title="State">
            {epic.state_name || EPIC_COLUMNS.find((c) => c.key === epicColumn(epic.state_group))!.kanban}
          </Chip>
        )}
        <Chip icon={<FileText className="size-3" />} title="Stories">
          {epic.stories}
        </Chip>
        <Chip icon={<SignalHigh className="size-3" />} title="Points">
          {epic.points}
        </Chip>
        {epic.target_date && (
          <Chip icon={<Calendar className="size-3" />} title="Target date">
            {renderFormattedDate(epic.target_date, "MMM dd")}
          </Chip>
        )}
        <Chip icon={<History className="size-3" />} title="Last updated">
          {calculateTimeAgo(epic.updated_at)}
        </Chip>
      </span>
      <span className="flex items-center gap-2 text-12 text-tertiary">
        <Users className="size-3.5" />
        <span className="truncate">{teams.get(epic.project_id)}</span>
        <span aria-hidden>·</span>
        <Owners ids={epic.owner_ids} names={names} />
      </span>
    </Link>
  );
}

function epicCell(
  key: TEpicColumnKey,
  epic: TEpic,
  slug: string,
  names: Map<string, string>,
  teams: Map<string, string>
) {
  switch (key) {
    case "id":
      return <span className="whitespace-nowrap text-secondary">{epic.key}</span>;
    case "name":
      return (
        <Link to={`/${slug}/browse/${epic.key}/`} className="text-primary hover:underline">
          {epic.name}
        </Link>
      );
    case "stories":
      return epic.stories;
    case "points":
      return epic.points || "–";
    case "teams":
      return <span className="text-secondary">{teams.get(epic.project_id)}</span>;
    case "owners":
      return <Owners ids={epic.owner_ids} names={names} />;
    case "state":
      return epic.state_name;
    case "progress":
      return (
        <span className="flex items-center gap-2">
          <ProgressBar percent={epicProgress(epic)} />
          <span className="w-10 text-right text-secondary">{epicProgress(epic)}%</span>
        </span>
      );
    case "start":
      return date(epic.start_date);
    case "target":
      return date(epic.target_date);
    case "updated":
      return calculateTimeAgo(epic.updated_at);
  }
}

/** A new epic: its name and the project it belongs to. */
function EpicForm({
  slug,
  projects,
  defaultProject,
  onAdded,
  onCancel,
}: {
  slug: string;
  projects: TEpicsResponse["projects"];
  defaultProject?: string;
  onAdded: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [project, setProject] = useState(defaultProject ?? projects[0]!.id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await agileService.create(slug, project, [name.trim()], "epic");
      onAdded();
    } catch (err) {
      setError(planningError(err));
      setSaving(false);
    }
  };
  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <label className={agileField}>
        Name
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens because someone asked to type
          autoFocus
          maxLength={255}
          placeholder="For example, Checkout redesign"
          className={agileInput}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {!defaultProject && (
        <label className={agileField}>
          Project
          <select className={agileInput} value={project} onChange={(event) => setProject(event.target.value)}>
            {projects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && (
        <p role="alert" className="text-13 text-danger-primary">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="xl" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="xl" loading={saving} disabled={!name.trim()}>
          Create epic
        </Button>
      </div>
    </form>
  );
}

/** With projectId (a project's Agile planning), only that project's epics; the layout sits in ?layout=, since ?view= picks the Agile view. */
export function EpicsPage({ workspaceSlug, projectId }: { workspaceSlug: string; projectId?: string }) {
  const [params, setParams] = useSearchParams();
  const layout = params.get("layout");
  const view: TView = layout === "kanban" || layout === "column" ? layout : "table";
  const [filter, setFilter] = useState(EMPTY_EPIC_FILTER);
  const [groupBy, setGroupBy] = useState<TEpicGroupBy>("none");
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState<TEpicColumn | null>(null);
  const [pages, setPages] = useState<Record<string, number>>({});
  const display = useDisplayColumns("epics", TABLE_COLUMNS);

  const { data, error, mutate } = useSWR(["workspace-epics", workspaceSlug], () =>
    agileService.workspaceEpics(workspaceSlug)
  );
  const names = useMemo(() => new Map(data?.members.map((m) => [m.id, m.name])), [data]);
  const teams = useMemo(() => new Map(data?.projects.map((p) => [p.id, p.name])), [data]);
  const epics = useMemo(
    () =>
      filterEpics(
        (data?.epics ?? []).filter((epic) => !projectId || epic.project_id === projectId),
        filter
      ),
    [data, filter, projectId]
  );
  const byColumn = (key: TEpicColumn) => epics.filter((epic) => epicColumn(epic.state_group) === key);

  const isFiltered = Object.values(filter).some((value) => value.length > 0);
  const setView = (next: TView) => {
    const copy = new URLSearchParams(params);
    if (next === "table") copy.delete("layout");
    else copy.set("layout", next);
    setParams(copy, { replace: true });
  };
  const card = (epic: TEpic) => (
    <EpicCard
      key={epic.id}
      epic={epic}
      slug={workspaceSlug}
      names={names}
      teams={teams}
      showState={view === "column"}
    />
  );

  return (
    <AgilePage>
      <AgileHeading
        title="Epics"
        description={
          projectId
            ? "Large pieces of work in this project, and how much of each is done."
            : "Large pieces of work across your projects, and how much of each is done."
        }
      >
        {data && data.projects.length > 0 && (
          <Button variant="primary" size="xl" prependIcon={<Plus />} onClick={() => setAdding(true)}>
            New epic
          </Button>
        )}
      </AgileHeading>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ToolbarSearch
            value={filter.search}
            onChange={(search) => setFilter({ ...filter, search })}
            placeholder="Search epics"
          />
          <ChecklistFilter
            label="Owners"
            icon={<User className="size-3.5" />}
            options={data?.members ?? []}
            selected={filter.owners}
            onChange={(owners) => setFilter({ ...filter, owners })}
          />
          {!projectId && (
            <ChecklistFilter
              label="Projects"
              icon={<Users className="size-3.5" />}
              options={data?.projects ?? []}
              selected={filter.projects}
              onChange={(projects) => setFilter({ ...filter, projects })}
            />
          )}
          <ChecklistFilter
            label="States"
            icon={<Flag className="size-3.5" />}
            options={EPIC_COLUMNS.map((column) => ({ id: column.key, name: column.kanban }))}
            selected={filter.columns}
            onChange={(columns) => setFilter({ ...filter, columns: columns as TEpicColumn[] })}
          />
          <ChecklistFilter
            label="Labels"
            icon={<Tag className="size-3.5" />}
            options={data?.labels ?? []}
            selected={filter.labels}
            onChange={(labels) => setFilter({ ...filter, labels })}
          />
        </div>
        <div className="flex items-center gap-2">
          {view === "table" && (
            <>
              <ToolbarSelect label="Group" value={groupBy} options={GROUPS} onChange={setGroupBy} />
              <DisplayColumnsMenu columns={TABLE_COLUMNS} isShown={display.isShown} toggle={display.toggle} />
            </>
          )}
          <ToolbarViews views={VIEWS} value={view} onChange={setView} />
        </div>
      </div>

      {error && !data && <LoadFailed message="Epics could not be loaded." onRetry={() => void mutate()} />}
      {!data && !error && <ListLoading />}
      {data && epics.length === 0 && (
        <EmptyState
          title={isFiltered ? "No matching epics" : "No epics yet"}
          action={
            isFiltered && (
              <Button variant="secondary" size="xl" onClick={() => setFilter(EMPTY_EPIC_FILTER)}>
                Clear filters
              </Button>
            )
          }
        >
          {isFiltered
            ? "Nothing matches this search and these filters."
            : "An epic groups the stories of one larger goal. Add one, then link stories to it from a work item's Agile details."}
        </EmptyState>
      )}
      {adding && data && (
        <AgileDialog title="New epic" onClose={() => setAdding(false)}>
          <EpicForm
            slug={workspaceSlug}
            projects={data.projects}
            defaultProject={projectId ?? (filter.projects.length === 1 ? filter.projects[0] : undefined)}
            onAdded={() => {
              void mutate();
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        </AgileDialog>
      )}

      {epics.length > 0 && view === "kanban" && (
        <div className="grid gap-4 md:grid-cols-3">
          {EPIC_COLUMNS.map((column) => (
            <section key={column.key} className="flex flex-col gap-3">
              <h2 className="flex items-center gap-2 text-14 font-medium text-primary">
                {column.kanban}
                <span className="rounded-sm bg-layer-2 px-1.5 text-12 text-secondary">
                  {byColumn(column.key).length}
                </span>
              </h2>
              {byColumn(column.key).map(card)}
            </section>
          ))}
        </div>
      )}

      {epics.length > 0 && view === "column" && (
        <div className={cn("grid gap-4", expanded ? "grid-cols-1" : "md:grid-cols-[1fr_2fr_1fr]")}>
          {EPIC_COLUMNS.filter((column) => !expanded || expanded === column.key).map((column) => {
            const list = byColumn(column.key);
            const paged = pageOf(list, pages[column.key] ?? 1, COLUMN_PAGE);
            const first = list.length === 0 ? 0 : (paged.page - 1) * COLUMN_PAGE + 1;
            return (
              <section key={column.key} className="flex flex-col gap-3">
                <h2 className="flex items-center gap-2 text-16 font-medium text-primary">
                  {column.column}
                  <span className="rounded-sm bg-layer-2 px-1.5 text-12 text-secondary">{list.length}</span>
                  <button
                    type="button"
                    aria-label={expanded ? `Show all columns` : `Expand ${column.column}`}
                    title={expanded ? "Show all columns" : "Expand"}
                    onClick={() => setExpanded(expanded ? null : column.key)}
                    className="hover:text-accent-primary-hover text-accent-primary"
                  >
                    {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                  </button>
                  {list.length > 0 && (
                    <span className="font-normal ml-auto text-12 text-tertiary">
                      ({first}–{first + paged.items.length - 1})
                    </span>
                  )}
                </h2>
                {list.length === 0 && (
                  <p className="text-center text-13 text-secondary">
                    There are no {column.column.toLowerCase()} epics.
                  </p>
                )}
                {paged.items.map(card)}
                {list.length > 0 && (
                  <nav className="flex items-center justify-center gap-2 text-13" aria-label={`${column.column} pages`}>
                    <button
                      type="button"
                      disabled={paged.page === 1}
                      onClick={() => setPages({ ...pages, [column.key]: paged.page - 1 })}
                      className="px-2 text-secondary disabled:opacity-40"
                      aria-label="Previous page"
                    >
                      ‹
                    </button>
                    <span className="rounded-md border border-subtle px-2">{paged.page}</span>
                    <button
                      type="button"
                      disabled={paged.page === paged.pages}
                      onClick={() => setPages({ ...pages, [column.key]: paged.page + 1 })}
                      className="px-2 text-secondary disabled:opacity-40"
                      aria-label="Next page"
                    >
                      ›
                    </button>
                  </nav>
                )}
              </section>
            );
          })}
        </div>
      )}

      {epics.length > 0 && view === "table" && (
        <div className="overflow-x-auto rounded-lg border border-subtle">
          <table className="w-full min-w-[880px] border-collapse text-13">
            <thead>
              <tr className="border-b border-subtle text-left text-12 text-secondary">
                {display.shown.map((column) => (
                  <th
                    key={column.key}
                    className={cn("px-3 py-2.5 font-medium first:pl-4", RIGHT_ALIGNED.has(column.key) && "text-right")}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            {groupEpics(epics, groupBy, data!).map((group) => (
              <tbody key={group.key}>
                {groupBy !== "none" && (
                  <tr>
                    <th
                      colSpan={display.shown.length}
                      className="bg-layer-1 py-1.5 pl-4 text-left text-12 font-semibold text-secondary"
                    >
                      {group.label} <span className="font-normal text-tertiary">{group.epics.length}</span>
                    </th>
                  </tr>
                )}
                {group.epics.map((epic) => (
                  <tr
                    key={`${group.key}-${epic.id}`}
                    className="border-b border-subtle last:border-b-0 hover:bg-layer-transparent-hover"
                  >
                    {display.shown.map((column) => (
                      <td
                        key={column.key}
                        className={cn("px-3 py-2.5 first:pl-4", RIGHT_ALIGNED.has(column.key) && "text-right")}
                      >
                        {epicCell(column.key, epic, workspaceSlug, names, teams)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {epics.length > 0 && view === "table" && (
        <p className="mt-2 text-12 text-secondary">{epics.length === 1 ? "1 epic" : `${epics.length} epics`}</p>
      )}
    </AgilePage>
  );
}
