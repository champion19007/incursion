/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useSearchParams } from "react-router";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import {
  ArrowRight,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Flag,
  HeartPulse,
  LayoutGrid,
  Map as MapIcon,
  Plus,
  Rows3,
  Search,
  User,
  Users,
  X,
} from "lucide-react";
import { Avatar, CustomMenu, EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { cn, getFileURL, renderFormattedPayloadDate } from "@plane/utils";
import { ChecklistFilter, type TChecklistOption } from "@/components/common/checklist-filter";
import { DisplayColumnsMenu, useDisplayColumns, type TDisplayColumn } from "@/components/common/display-columns";
import { FieldColumn, FieldTile, FieldTileGroup } from "@/components/common/field-tile";
import { DateDropdown } from "@/components/dropdowns/date";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { planningInput } from "@/components/planning/styles";
import { useMember } from "@/hooks/store/use-member";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import { agileService } from "@/services/agile.service";
import {
  DEFAULT_OBJECTIVE_FILTER,
  EMPTY_OBJECTIVE_FILTER,
  HEALTH_LABEL,
  HEALTHS,
  STATE_LABEL,
  STATES,
  filterObjectives,
  groupObjectives,
  healthOf,
  milestonesDone,
  percent,
  teamsOf,
  type TData,
  type THealth,
  type THealthKey,
  type TInitiative,
  type TMilestone,
  type TLinkedEpic,
  toLinkedEpic,
  withEpicProgress,
  type TObjectiveFilter,
  type TObjectiveGroupBy,
  type TUpdate,
} from "./objectives-data";

type TView = "cards" | "table" | "roadmap";
const VIEWS: { key: TView; label: string; icon: typeof Rows3 }[] = [
  { key: "cards", label: "Card view", icon: LayoutGrid },
  { key: "table", label: "Table view", icon: Rows3 },
  { key: "roadmap", label: "Roadmap", icon: MapIcon },
];

type TObjectiveColumn =
  | "name"
  | "owners"
  | "health"
  | "latest"
  | "teams"
  | "state"
  | "milestones"
  | "progress"
  | "epics"
  | "stories"
  | "target"
  | "created"
  | "updated";
/** Shortcut's objective columns that our data has, with Shortcut's defaults. */
const TABLE_COLUMNS: TDisplayColumn<TObjectiveColumn>[] = [
  { key: "name", label: "Name", locked: true },
  { key: "owners", label: "Owners", shown: true },
  { key: "health", label: "Health", shown: true },
  { key: "latest", label: "Latest Health Update", shown: true },
  { key: "teams", label: "Teams", shown: true },
  { key: "state", label: "State" },
  { key: "milestones", label: "Milestone Progress", shown: true },
  { key: "progress", label: "Epic Progress", shown: true },
  { key: "epics", label: "Epics" },
  { key: "stories", label: "Stories" },
  { key: "target", label: "Target", shown: true },
  { key: "created", label: "Created On", shown: true },
  { key: "updated", label: "Last Updated", shown: true },
];

const HEALTH: Record<THealth, { label: string; className: string }> = {
  on_track: { label: "On Track", className: "bg-success-subtle text-success-primary" },
  at_risk: { label: "At Risk", className: "bg-warning-subtle text-warning-primary" },
  off_track: { label: "Off Track", className: "bg-danger-subtle text-danger-primary" },
};

/** "Sep 30, 2024", from a YYYY-MM-DD date or Unix seconds. */
const longDate = (value: string | number) =>
  (typeof value === "number" ? new Date(value * 1000) : new Date(`${value.slice(0, 10)}T00:00:00`)).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", year: "numeric" }
  );
const overdue = (initiative: TInitiative) =>
  !!initiative.target_date &&
  initiative.status !== "completed" &&
  initiative.target_date < new Date().toISOString().slice(0, 10);

function HealthBadge({ health }: { health: THealthKey }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-13 font-medium",
        health === "none" ? "bg-layer-2 text-secondary" : HEALTH[health].className
      )}
    >
      {HEALTH_LABEL[health]}
    </span>
  );
}

function Progress({ value, tone = "success" }: { value: number; tone?: "success" | "accent" }) {
  return (
    <span className="flex items-center gap-3">
      <span className="block h-2 w-full overflow-hidden rounded-full bg-layer-2" aria-hidden>
        <span
          className={cn("block h-full rounded-full", tone === "accent" ? "bg-accent-primary" : "bg-success-primary")}
          style={{ width: `${value}%` }}
        />
      </span>
      <span className="w-10 shrink-0 text-right text-13 text-primary">{value}%</span>
    </span>
  );
}

function Person({ name, src }: { name: string; src?: string }) {
  return (
    <span title={name} className="inline-flex shrink-0">
      <Avatar name={name} src={src ? getFileURL(src) : undefined} size={24} shape="circle" />
    </span>
  );
}

function Teams({ ids, nameOf }: { ids: string[]; nameOf: (id: string) => string }) {
  if (ids.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {ids.map((id) => (
        <span
          key={id}
          title={nameOf(id)}
          className="inline-flex items-center gap-1 rounded-md bg-layer-2 px-1.5 py-0.5 text-12 text-secondary"
        >
          <Users className="size-3" />
          <span className="max-w-24 truncate">{nameOf(id)}</span>
        </span>
      ))}
    </span>
  );
}

function StateIcon({ status }: { status: TInitiative["status"] }) {
  if (status === "completed") return <CircleCheck className="size-4 text-success-primary" />;
  if (status === "active") return <CircleDot className="size-4 text-accent-primary" />;
  return <CircleDashed className="size-4 text-tertiary" />;
}

const api = async (path: string, method = "GET", body?: unknown) => {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(String(data.error ?? response.status));
  return data;
};

const showError = (title: string, error: unknown) =>
  setToast({ type: TOAST_TYPE.ERROR, title, message: String((error as Error).message) });

const DAY = 24 * 60 * 60 * 1000;
const time = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);

/** Workspace > Objectives (Shortcut's name; initiatives here): goals above epics from any project, with health updates and milestones. */
export const InitiativesPage = observer(function InitiativesPage({ workspaceSlug }: { workspaceSlug: string }) {
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/initiatives`;
  const data = useSWR(["initiatives", workspaceSlug], async () => (await api(base)) as unknown as TData);
  // Same key as the Epics page, so the two share one fetch.
  const epicData = useSWR(["workspace-epics", workspaceSlug], () => agileService.workspaceEpics(workspaceSlug));
  const {
    workspace: { getWorkspaceMemberDetails, workspaceMemberIds },
  } = useMember();
  const { getProjectById } = useProject();
  const { data: me } = useUser();
  const [params, setParams] = useSearchParams();
  const view: TView =
    params.get("view") === "table" || params.get("view") === "roadmap" ? (params.get("view") as TView) : "cards";
  const [filter, setFilter] = useState<TObjectiveFilter>(DEFAULT_OBJECTIVE_FILTER);
  const [groupBy, setGroupBy] = useState<TObjectiveGroupBy>("state");
  const display = useDisplayColumns("objectives", TABLE_COLUMNS);
  const [editing, setEditing] = useState<Partial<TInitiative> | null>(null);
  const [updating, setUpdating] = useState<{ id: string; health: THealth; body: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; updates: TUpdate[] } | null>(null);
  const [milestoneDraft, setMilestoneDraft] = useState<Record<string, { name: string; date: string }>>({});
  const [addingMilestone, setAddingMilestone] = useState<string | null>(null);

  const refresh = () => data.mutate();
  const member = (userId: string | null) => (userId ? getWorkspaceMemberDetails(userId)?.member : undefined);
  const nameOf = (userId: string | null) => member(userId)?.display_name || "No Owner";

  const setView = (next: TView) => {
    const copy = new URLSearchParams(params);
    if (next === "cards") copy.delete("view");
    else copy.set("view", next);
    setParams(copy, { replace: true });
  };

  const save = async () => {
    if (!editing?.name?.trim()) return;
    const body = {
      name: editing.name,
      description: editing.description ?? "",
      status: editing.status ?? "planned",
      target_date: editing.target_date || null,
      owner_id: editing.owner_id || null,
      epic_ids: editing.epic_ids ?? [],
    };
    try {
      await (editing.id ? api(`${base}/${editing.id}`, "PATCH", body) : api(base, "POST", body));
      setEditing(null);
      await refresh();
    } catch (error) {
      showError("Not saved", error);
    }
  };

  const postUpdate = async () => {
    if (!updating) return;
    try {
      await api(`${base}/${updating.id}/updates`, "POST", { health: updating.health, body: updating.body });
      setUpdating(null);
      setHistory(null);
      await refresh();
    } catch (error) {
      showError("Update not posted", error);
    }
  };

  const toggleHistory = async (id: string) => {
    if (history?.id === id) {
      setHistory(null);
      return;
    }
    try {
      const result = (await api(`${base}/${id}/updates`)) as unknown as { updates: TUpdate[] };
      setHistory({ id, updates: result.updates });
    } catch (error) {
      showError("Could not load updates", error);
    }
  };

  const milestoneCall = async (path: string, method: string, body?: unknown) => {
    try {
      await api(path, method, body);
      await refresh();
      return true;
    } catch (error) {
      showError("Milestone not saved", error);
      return false;
    }
  };

  const addMilestone = async (initiativeId: string) => {
    const draft = milestoneDraft[initiativeId];
    if (!draft?.name.trim()) return;
    const saved = await milestoneCall(`${base}/${initiativeId}/milestones`, "POST", {
      name: draft.name,
      target_date: draft.date || null,
    });
    if (saved) {
      setMilestoneDraft({ ...milestoneDraft, [initiativeId]: { name: "", date: "" } });
      setAddingMilestone(null);
    }
  };

  const setDraft = (initiativeId: string, change: Partial<{ name: string; date: string }>) =>
    setMilestoneDraft({
      ...milestoneDraft,
      [initiativeId]: {
        name: change.name ?? milestoneDraft[initiativeId]?.name ?? "",
        date: change.date ?? milestoneDraft[initiativeId]?.date ?? "",
      },
    });

  const remove = async (id: string) => {
    if (
      !window.confirm("Delete this objective with its updates and milestones? Its epics stay. This cannot be undone.")
    )
      return;
    try {
      await api(`${base}/${id}`, "DELETE");
      await refresh();
    } catch {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Not deleted",
        message: "Only its creator or an admin can delete it.",
      });
    }
  };

  const epics = (epicData.data?.epics ?? []).map(toLinkedEpic);
  const epicById = new Map(epics.map((epic) => [epic.id, epic]));
  const initiatives = withEpicProgress(data.data?.initiatives ?? [], epicById);
  const shownObjectives = filterObjectives(initiatives, filter, epicById);
  const teamOptions = [...new Set(epics.map((epic) => epic.project_id))].map((id) => ({
    id,
    name: getProjectById(id)?.name ?? epics.find((epic) => epic.project_id === id)?.identifier ?? id,
  }));
  // Shortcut lists you first, then everyone else under "Other Members".
  const ownerOptions: TChecklistOption[] = [
    { id: "none", name: "No Owner" },
    ...(me ? [{ id: me.id, name: me.display_name || "Me" }] : []),
    ...(workspaceMemberIds ?? [])
      .filter((id) => id !== me?.id)
      .map((id) => ({ id, name: nameOf(id), group: "Other Members" })),
  ];
  const actions = (initiative: TInitiative) => (
    <CustomMenu ellipsis placement="bottom-end" ariaLabel={`${initiative.name} actions`}>
      <CustomMenu.MenuItem onClick={() => setUpdating({ id: initiative.id, health: "on_track", body: "" })}>
        Post update
      </CustomMenu.MenuItem>
      {initiative.latest_update && (
        <CustomMenu.MenuItem onClick={() => void toggleHistory(initiative.id)}>
          {history?.id === initiative.id ? "Hide updates" : "All updates"}
        </CustomMenu.MenuItem>
      )}
      <CustomMenu.MenuItem onClick={() => setEditing(initiative)}>Edit</CustomMenu.MenuItem>
      <CustomMenu.MenuItem onClick={() => void remove(initiative.id)}>Delete</CustomMenu.MenuItem>
    </CustomMenu>
  );
  const updatesList = (initiative: TInitiative) =>
    history?.id === initiative.id && (
      <ul className="flex flex-col gap-1 border-l border-subtle pl-3">
        {history.updates.map((update) => (
          <li key={update.id ?? update.created_at} className="text-12">
            <HealthBadge health={update.health} />{" "}
            <span className="text-secondary">
              {update.author ?? "Someone"}, {new Date(update.created_at * 1000).toLocaleDateString()}:{" "}
            </span>
            {update.body}
          </li>
        ))}
      </ul>
    );

  const cell = (key: TObjectiveColumn, initiative: TInitiative): React.ReactNode => {
    switch (key) {
      case "name":
        return (
          <button
            type="button"
            className="text-left text-primary hover:underline"
            onClick={() => setEditing(initiative)}
          >
            {initiative.name}
          </button>
        );
      case "owners":
        return <Person name={nameOf(initiative.owner_id)} src={member(initiative.owner_id)?.avatar_url} />;
      case "health":
        return <HealthBadge health={healthOf(initiative)} />;
      case "latest":
        return initiative.latest_update ? (
          <span className="flex items-start gap-2">
            <Person name={initiative.latest_update.author ?? "Someone"} />
            <span className="min-w-0">
              <span className="line-clamp-1 text-primary">
                {initiative.latest_update.body || HEALTH_LABEL[initiative.latest_update.health]}
              </span>
              <span className="text-12 text-tertiary">
                {new Date(initiative.latest_update.created_at * 1000).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
              </span>
            </span>
          </span>
        ) : null;
      case "teams":
        return <Teams ids={teamsOf(initiative, epicById)} nameOf={(id) => getProjectById(id)?.name ?? id} />;
      case "state":
        return STATE_LABEL[initiative.status];
      case "milestones":
        return initiative.milestones.length === 0 ? (
          <span className="text-tertiary">-</span>
        ) : (
          <Progress value={percent(milestonesDone(initiative), initiative.milestones.length)} tone="accent" />
        );
      case "progress":
        return initiative.total === 0 ? (
          <span className="text-tertiary">-</span>
        ) : (
          <Progress value={percent(initiative.done, initiative.total)} />
        );
      case "epics":
        return initiative.epic_ids.length;
      case "stories":
        return initiative.total;
      case "target":
        return initiative.target_date ? (
          <span className={overdue(initiative) ? "text-danger-primary" : ""}>{longDate(initiative.target_date)}</span>
        ) : (
          "-"
        );
      case "created":
        return initiative.created_at ? longDate(initiative.created_at) : "-";
      case "updated":
        return initiative.updated_at ? longDate(initiative.updated_at) : "-";
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <header className="flex shrink-0 flex-col gap-3 px-5 pt-4 pb-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-18 font-bold">Objectives</h1>
          <Button variant="primary" size="lg" onClick={() => setEditing({ status: "planned", epic_ids: [] })}>
            Create Objective
          </Button>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-12 text-secondary">Filter</span>
              <span className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-tertiary" />
                <input
                  type="search"
                  placeholder="Search Objectives..."
                  className={cn(planningInput, "h-8 min-h-8 w-56 pl-8")}
                  value={filter.search}
                  onChange={(event) => setFilter({ ...filter, search: event.target.value })}
                />
              </span>
            </label>
            <ChecklistFilter
              label="States"
              icon={<LayoutGrid className="size-3.5" />}
              options={STATES.map((state) => ({ id: state.key, name: state.label }))}
              selected={filter.states}
              onChange={(states) => setFilter({ ...filter, states })}
            />
            <ChecklistFilter
              label="Health"
              icon={<HeartPulse className="size-3.5" />}
              options={HEALTHS.map((health) => ({ id: health.key, name: health.label }))}
              selected={filter.healths}
              onChange={(healths) => setFilter({ ...filter, healths })}
            />
            <ChecklistFilter
              label="Teams"
              icon={<Users className="size-3.5" />}
              options={teamOptions}
              selected={filter.teams}
              onChange={(teams) => setFilter({ ...filter, teams })}
              searchable
            />
            <ChecklistFilter
              label="Owners"
              icon={<User className="size-3.5" />}
              options={ownerOptions}
              selected={filter.owners}
              onChange={(owners) => setFilter({ ...filter, owners })}
              searchable
            />
            <button
              type="button"
              onClick={() => setFilter(EMPTY_OBJECTIVE_FILTER)}
              className="h-8 rounded-md border border-subtle bg-surface-1 px-3 text-13 font-medium text-primary hover:bg-layer-1-hover"
            >
              Clear Filters
            </button>
          </div>
          <div className="flex items-end gap-2">
            {view === "table" && (
              <div className="flex flex-col gap-1">
                <span className="text-12 text-secondary">Group By</span>
                <span className="flex h-8 items-center gap-1 rounded-md border border-accent-strong bg-surface-1 pr-1 pl-2.5 text-13 font-medium">
                  <select
                    aria-label="Group by"
                    className="bg-transparent focus:outline-none"
                    value={groupBy}
                    onChange={(event) => setGroupBy(event.target.value as TObjectiveGroupBy)}
                  >
                    <option value="none">None</option>
                    <option value="state">State</option>
                    <option value="health">Health</option>
                    <option value="owner">Owner</option>
                  </select>
                  {groupBy !== "none" && (
                    <button
                      type="button"
                      aria-label="Stop grouping"
                      onClick={() => setGroupBy("none")}
                      className="text-tertiary hover:text-primary"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </span>
              </div>
            )}
            {view === "table" && (
              <DisplayColumnsMenu columns={TABLE_COLUMNS} isShown={display.isShown} toggle={display.toggle} />
            )}
            <div className="flex flex-col gap-1">
              <span className="text-12 text-secondary">View</span>
              <span className="flex h-8 rounded-md border border-subtle p-0.5">
                {VIEWS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    aria-pressed={view === item.key}
                    onClick={() => setView(item.key)}
                    className="inline-flex w-8 items-center justify-center rounded-sm text-tertiary hover:text-primary aria-pressed:bg-accent-subtle aria-pressed:text-accent-primary"
                  >
                    <item.icon className="size-4" />
                  </button>
                ))}
              </span>
            </div>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-auto px-5 pb-5">
        {data.error && (
          <p role="alert" className="text-13 text-secondary">
            Could not load objectives. Check your connection.{" "}
            <button type="button" className="font-medium text-primary underline" onClick={() => void data.mutate()}>
              Try again
            </button>
          </p>
        )}
        {!data.data && !data.error && <p className="text-13 text-secondary">Loading objectives…</p>}
        {view === "roadmap" ? (
          <Roadmap epics={epics} initiatives={shownObjectives} />
        ) : data.data && initiatives.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
            <h2 className="text-18 font-bold text-primary">Plan the big goals</h2>
            <p className="text-13 text-secondary">
              An objective groups epics from any project under one goal, with an owner, a state, a target date, health
              updates and milestones.
            </p>
            <Button variant="primary" size="lg" onClick={() => setEditing({ status: "planned", epic_ids: [] })}>
              Create the first objective
            </Button>
          </div>
        ) : data.data && shownObjectives.length === 0 ? (
          <p className="py-10 text-center text-13 text-secondary">No objectives match these filters.</p>
        ) : view === "table" ? (
          <div className="overflow-x-auto rounded-lg border border-subtle">
            <table className="w-full min-w-[960px] border-collapse text-13">
              {groupObjectives(shownObjectives, groupBy, nameOf).map((group) => (
                <tbody key={group.key}>
                  {groupBy !== "none" && (
                    <tr>
                      <th
                        colSpan={display.shown.length + 1}
                        className="border-b border-subtle bg-layer-1 py-2 pl-3 text-left text-13 font-semibold text-primary"
                      >
                        {group.label} <span className="font-normal text-tertiary">{group.items.length}</span>
                      </th>
                    </tr>
                  )}
                  <tr className="border-b border-subtle text-left text-secondary">
                    {display.shown.map((column) => (
                      <th key={column.key} className="px-3 py-2 font-medium whitespace-nowrap">
                        {column.label}
                      </th>
                    ))}
                    <th className="w-10" aria-label="Actions" />
                  </tr>
                  {group.items.map((initiative) => (
                    <tr key={initiative.id} className="border-b border-subtle align-middle hover:bg-layer-1-hover">
                      {display.shown.map((column) => (
                        <td key={column.key} className="px-3 py-2.5">
                          {cell(column.key, initiative)}
                        </td>
                      ))}
                      <td className="pr-2">{actions(initiative)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
            <p className="px-3 py-2.5 text-13 text-secondary">
              Showing 1-{shownObjectives.length} of {shownObjectives.length} results
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] items-start gap-4">
            {shownObjectives.map((initiative) => {
              const owner = member(initiative.owner_id);
              return (
                <li
                  key={initiative.id}
                  className="shadow-sm flex flex-col gap-3 rounded-lg border border-subtle bg-surface-1 p-4 dark:bg-layer-2"
                >
                  <div className="flex items-center gap-2">
                    <HealthBadge health={healthOf(initiative)} />
                  </div>
                  <button
                    type="button"
                    className="text-15 text-left font-semibold text-primary hover:underline"
                    onClick={() => setEditing(initiative)}
                  >
                    {initiative.name}
                  </button>
                  <div className="grid grid-cols-2 divide-x divide-subtle">
                    <div className="flex flex-col gap-1.5 pr-4">
                      <span className="text-12 text-secondary">Milestone Progress</span>
                      {initiative.milestones.length === 0 ? (
                        <span className="text-12 text-tertiary">No Milestones</span>
                      ) : (
                        <Progress
                          value={percent(milestonesDone(initiative), initiative.milestones.length)}
                          tone="accent"
                        />
                      )}
                    </div>
                    <div className="flex flex-col gap-1.5 pl-4">
                      <span className="text-12 text-secondary">Epic Progress</span>
                      {initiative.epic_ids.length === 0 ? (
                        <span className="text-12 text-tertiary">No Epics</span>
                      ) : (
                        <Progress value={percent(initiative.done, initiative.total)} />
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-13">
                    <span className="flex items-center gap-1.5 text-primary">
                      <StateIcon status={initiative.status} />
                      {STATE_LABEL[initiative.status]}
                    </span>
                    {initiative.target_date && (
                      <span className={overdue(initiative) ? "text-danger-primary" : "text-secondary"}>
                        Target {longDate(initiative.target_date)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {owner && <Person name={nameOf(initiative.owner_id)} src={owner.avatar_url} />}
                    <Teams ids={teamsOf(initiative, epicById)} nameOf={(id) => getProjectById(id)?.name ?? id} />
                  </div>
                  {initiative.description && <p className="text-13 text-secondary">{initiative.description}</p>}
                  {(initiative.epic_ids.length > 0 || initiative.milestones.length > 0) && (
                    <ul className="flex flex-col divide-y divide-subtle rounded-md border border-subtle">
                      {initiative.epic_ids.map((id) => {
                        const epic = epicById.get(id);
                        return epic ? (
                          <li key={id} className="flex items-start gap-3 px-3 py-2.5">
                            <Flag className="mt-0.5 size-4 shrink-0 text-accent-primary" />
                            <span className="flex min-w-0 flex-1 flex-col gap-1">
                              <span className="truncate text-13 text-primary">
                                {epic.identifier} · {epic.name}
                              </span>
                              <Progress value={percent(epic.done, epic.total)} />
                            </span>
                          </li>
                        ) : null;
                      })}
                      {initiative.milestones.map((milestone) => (
                        <li key={milestone.id} className="flex items-center gap-3 px-3 py-2.5 text-13">
                          <input
                            type="checkbox"
                            aria-label={`${milestone.name} reached`}
                            checked={milestone.done === 1}
                            onChange={(event) =>
                              void milestoneCall(`${base}/${initiative.id}/milestones/${milestone.id}`, "PATCH", {
                                done: event.target.checked,
                              })
                            }
                          />
                          <span
                            className={cn("flex-1", milestone.done ? "text-secondary line-through" : "text-primary")}
                          >
                            {milestone.name}
                          </span>
                          {milestone.target_date && (
                            <span className="text-12 text-secondary">{longDate(milestone.target_date)}</span>
                          )}
                          <button
                            type="button"
                            aria-label={`Remove ${milestone.name}`}
                            className="text-tertiary hover:text-primary"
                            onClick={() =>
                              void milestoneCall(`${base}/${initiative.id}/milestones/${milestone.id}`, "DELETE")
                            }
                          >
                            <X className="size-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {updatesList(initiative)}
                  {addingMilestone === initiative.id && (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void addMilestone(initiative.id);
                      }}
                    >
                      <input
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens because someone asked to type
                        autoFocus
                        value={milestoneDraft[initiative.id]?.name ?? ""}
                        onChange={(event) => setDraft(initiative.id, { name: event.target.value })}
                        placeholder="New milestone"
                        aria-label="New milestone name"
                        className="min-w-0 flex-1 rounded-md border border-subtle bg-transparent px-2 py-1 text-12"
                      />
                      <input
                        type="date"
                        value={milestoneDraft[initiative.id]?.date ?? ""}
                        onChange={(event) => setDraft(initiative.id, { date: event.target.value })}
                        aria-label="Milestone date"
                        className="rounded-md border border-subtle bg-transparent px-2 py-0.5 text-12"
                      />
                      <Button variant="secondary" size="sm" type="submit">
                        Add
                      </Button>
                    </form>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(initiative)}
                        className="flex items-center gap-1 rounded-md border border-subtle px-2 py-0.5 text-12 text-primary hover:bg-layer-1-hover"
                      >
                        Add Epics <Plus className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingMilestone(addingMilestone === initiative.id ? null : initiative.id)}
                        className="flex items-center gap-1 rounded-md border border-subtle px-2 py-0.5 text-12 text-primary hover:bg-layer-1-hover"
                      >
                        Add Milestone <Plus className="size-3.5" />
                      </button>
                    </span>
                    {actions(initiative)}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ModalCore
        isOpen={!!updating}
        handleClose={() => setUpdating(null)}
        position={EModalPosition.TOP}
        width={EModalWidth.XL}
      >
        {updating && (
          <form
            className="relative flex flex-col gap-4 p-5"
            aria-label="Post an update"
            onSubmit={(event) => {
              event.preventDefault();
              void postUpdate();
            }}
          >
            <button
              type="button"
              aria-label="Close"
              onClick={() => setUpdating(null)}
              className="absolute top-4 right-4 grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-1-hover hover:text-primary"
            >
              <X className="size-4" />
            </button>
            <div>
              <h3 className="text-[20px] font-bold text-primary">Post an update</h3>
              <p className="text-13 text-secondary">Tell the team how this objective is going.</p>
            </div>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-14 font-bold text-primary">Health</legend>
              <div className="grid grid-cols-3 gap-1.5">
                {(Object.keys(HEALTH) as THealth[]).map((health) => (
                  <button
                    key={health}
                    type="button"
                    aria-pressed={updating.health === health}
                    onClick={() => setUpdating({ ...updating, health })}
                    className={cn(
                      "h-9 rounded-md border text-13 font-semibold transition-colors",
                      updating.health === health
                        ? cn("border-transparent", HEALTH[health].className)
                        : "border-subtle text-secondary hover:bg-layer-1-hover"
                    )}
                  >
                    {HEALTH[health].label}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="flex flex-col gap-1">
              <span className="text-14 font-bold text-primary">What changed</span>
              <textarea
                value={updating.body}
                onChange={(event) => setUpdating({ ...updating, body: event.target.value })}
                placeholder="What changed since the last update, and what is next"
                rows={5}
                className="resize-none rounded-lg border border-subtle bg-layer-1 px-3 py-2 text-14 text-primary placeholder:text-placeholder focus:border-strong focus:outline-none"
              />
            </label>
            <Button variant="primary" size="xl" type="submit" className="w-full">
              Post update
            </Button>
          </form>
        )}
      </ModalCore>

      {/* The same layout as Create module and Create cycle: name and description on the left,
          field tiles on the right, a close button instead of Cancel. */}
      <ModalCore
        isOpen={!!editing}
        handleClose={() => setEditing(null)}
        position={EModalPosition.TOP}
        width={EModalWidth.XXXXL}
      >
        {editing && (
          <form
            className="relative"
            aria-label={editing.id ? "Edit objective" : "New objective"}
            onSubmit={(event) => {
              event.preventDefault();
              if (editing.name?.trim()) void save();
            }}
          >
            <button
              type="button"
              aria-label="Close"
              onClick={() => setEditing(null)}
              className="absolute top-4 right-4 z-10 grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-1-hover hover:text-primary"
            >
              <X className="size-4" />
            </button>
            <div className="flex flex-col gap-5 p-5 md:flex-row">
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                <h3 className="text-[20px] font-bold text-primary">
                  {editing.id ? "Edit objective" : "Create objective"}
                </h3>
                <label className="flex flex-col gap-1">
                  <span className="text-14 font-bold text-primary">Name</span>
                  <input
                    // oxlint-disable-next-line jsx_a11y/no-autofocus -- the name is the first thing to type
                    autoFocus
                    value={editing.name ?? ""}
                    onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                    placeholder="e.g. Launch billing"
                    className="h-11 rounded-lg border border-subtle bg-layer-1 px-3 text-18 font-medium text-primary placeholder:text-placeholder focus:border-strong focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-14 font-bold text-primary">
                    Description <span className="font-normal text-tertiary">(optional)</span>
                  </span>
                  <textarea
                    value={editing.description ?? ""}
                    onChange={(event) => setEditing({ ...editing, description: event.target.value })}
                    placeholder="What it achieves and why it matters"
                    rows={4}
                    className="min-h-28 resize-none rounded-lg border border-subtle bg-layer-1 px-3 py-2 text-14 text-primary placeholder:text-placeholder focus:border-strong focus:outline-none"
                  />
                </label>
                <section className="flex flex-col gap-2">
                  <div>
                    <h4 className="text-14 font-bold text-primary">Epics</h4>
                    <p className="text-12 text-secondary">Pick the epics, from any project, that deliver this goal.</p>
                  </div>
                  {epics.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-subtle px-3 py-4 text-center text-13 text-secondary">
                      No epics in your projects yet. Create one under a project&apos;s Agile planning, then link it
                      here.
                    </p>
                  ) : (
                    <ul className="flex max-h-48 flex-col gap-0.5 overflow-auto">
                      {epics.map((epic) => {
                        const checked = editing.epic_ids?.includes(epic.id) ?? false;
                        return (
                          <li key={epic.id}>
                            <label
                              className={cn(
                                "flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2 text-13 transition-colors",
                                checked
                                  ? "border-accent-strong bg-accent-subtle"
                                  : "border-subtle hover:bg-layer-1-hover"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(event) =>
                                  setEditing({
                                    ...editing,
                                    epic_ids: event.target.checked
                                      ? [...(editing.epic_ids ?? []), epic.id]
                                      : (editing.epic_ids ?? []).filter((id) => id !== epic.id),
                                  })
                                }
                              />
                              <span className="shrink-0 rounded-sm bg-layer-2 px-1.5 text-11 font-semibold whitespace-nowrap text-secondary">
                                {epic.identifier}
                              </span>
                              <span className="truncate font-semibold text-primary">{epic.name}</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
              <FieldColumn className="md:pt-9">
                <p className="rounded-lg border border-accent-subtle bg-accent-subtle px-3 py-2.5 text-13 leading-5 text-primary">
                  An objective is a big goal. It groups epics from any project, with an owner, a target date and regular
                  health updates.
                </p>
                <FieldTileGroup>
                  <FieldTile label="State">
                    <select
                      value={editing.status ?? "planned"}
                      onChange={(event) =>
                        setEditing({ ...editing, status: event.target.value as TInitiative["status"] })
                      }
                      className="w-full cursor-pointer bg-transparent text-13 font-bold text-primary focus:outline-none"
                    >
                      {STATES.map(({ key: value, label }) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </FieldTile>
                  <FieldTile label="Owner">
                    <MemberDropdown
                      value={editing.owner_id ?? null}
                      onChange={(value) => setEditing({ ...editing, owner_id: value })}
                      multiple={false}
                      buttonVariant="transparent-with-text"
                      buttonContainerClassName="w-full"
                      buttonClassName="h-5 justify-start px-0 text-13 hover:bg-transparent"
                      placeholder="No owner"
                    />
                  </FieldTile>
                  <FieldTile label="Target date">
                    <DateDropdown
                      value={editing.target_date ?? null}
                      onChange={(value) =>
                        setEditing({ ...editing, target_date: value ? (renderFormattedPayloadDate(value) ?? "") : "" })
                      }
                      buttonVariant="transparent-with-text"
                      buttonContainerClassName="w-full"
                      buttonClassName="h-5 justify-start px-0 text-13 hover:bg-transparent"
                      placeholder="No date"
                    />
                  </FieldTile>
                </FieldTileGroup>
                <div className="mt-auto pt-2">
                  <Button
                    variant="primary"
                    size="xl"
                    type="submit"
                    className="w-full"
                    disabled={!editing.name?.trim()}
                    appendIcon={<ArrowRight />}
                  >
                    {editing.id ? "Save objective" : "Create objective"}
                  </Button>
                </div>
              </FieldColumn>
            </div>
          </form>
        )}
      </ModalCore>
    </div>
  );
});

/** Epics with dates on a month timeline, grouped by objective (with its milestones), then the rest. */
function Roadmap({ epics, initiatives }: { epics: TLinkedEpic[]; initiatives: TInitiative[] }) {
  const dated = epics.filter((epic) => epic.start_date || epic.target_date);
  const milestoneDates = initiatives.flatMap((initiative) =>
    initiative.milestones.filter((milestone) => milestone.target_date).map((milestone) => time(milestone.target_date!))
  );
  if (dated.length === 0 && milestoneDates.length === 0) {
    return (
      <p className="text-13 text-secondary">
        Give epics a start or target date, or objectives dated milestones, to see them on the roadmap.
      </p>
    );
  }
  const starts = [...dated.map((epic) => time(epic.start_date ?? epic.target_date!)), ...milestoneDates];
  const ends = [...dated.map((epic) => time(epic.target_date ?? epic.start_date!)), ...milestoneDates];
  const first = new Date(Math.min(...starts));
  const from = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1);
  const last = new Date(Math.max(...ends));
  const to = Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1);
  const span = to - from;
  const left = (at: number) => `${((at - from) / span) * 100}%`;
  const months: number[] = [];
  for (let at = from; at < to; at = Date.UTC(new Date(at).getUTCFullYear(), new Date(at).getUTCMonth() + 1, 1)) {
    months.push(at);
  }
  // oxlint-disable-next-line react/purity -- the roadmap marks today
  const today = Date.now();
  const groups = [
    ...initiatives.map((initiative) => ({
      key: initiative.id,
      title: initiative.name,
      milestones: initiative.milestones.filter((milestone) => milestone.target_date),
      rows: dated.filter((epic) => initiative.epic_ids.includes(epic.id)),
    })),
    {
      key: "rest",
      title: "Not in an objective",
      milestones: [] as TMilestone[],
      rows: dated.filter((epic) => !initiatives.some((initiative) => initiative.epic_ids.includes(epic.id))),
    },
  ].filter((group) => group.rows.length > 0 || group.milestones.length > 0);

  return (
    <div className="min-w-[720px]">
      <div className="relative ml-56 flex h-6 border-b border-subtle text-11 text-secondary">
        {months.map((month) => (
          <div key={month} className="flex-1 border-l border-subtle pl-1">
            {new Date(month).toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" })}
          </div>
        ))}
      </div>
      {groups.map((group) => (
        <section key={group.key} className="mt-3">
          <div className="flex h-6 items-center">
            <h3 className="w-56 shrink-0 truncate pr-2 text-12 font-medium text-secondary">{group.title}</h3>
            <div className="relative h-full flex-1">
              {group.milestones.map((milestone) => (
                <span
                  key={milestone.id}
                  className={`absolute top-1 size-3 -translate-x-1/2 rotate-45 ${milestone.done ? "bg-success-primary" : "bg-accent-primary"}`}
                  style={{ left: left(time(milestone.target_date!)) }}
                  title={`${milestone.name} · ${milestone.target_date}${milestone.done ? " · reached" : ""}`}
                />
              ))}
            </div>
          </div>
          {group.rows.map((epic) => {
            const start = time(epic.start_date ?? epic.target_date!);
            const end = time(epic.target_date ?? epic.start_date!) + DAY;
            return (
              <div key={epic.id} className="flex h-8 items-center">
                <div className="w-56 shrink-0 truncate pr-2 text-13" title={`${epic.identifier} · ${epic.name}`}>
                  {epic.identifier} · {epic.name}
                </div>
                <div className="relative h-full flex-1">
                  {today >= from && today <= to && (
                    <div
                      className="absolute top-0 h-full w-px bg-danger-primary"
                      style={{ left: left(today) }}
                      aria-hidden="true"
                    />
                  )}
                  <div
                    className="absolute top-1.5 h-5 overflow-hidden rounded-sm bg-accent-subtle"
                    style={{ left: left(start), width: `${Math.max(((end - start) / span) * 100, 1)}%` }}
                    title={`${epic.start_date ?? "?"} → ${epic.target_date ?? "?"} · ${percent(epic.done, epic.total)}% done`}
                  >
                    <div
                      className="h-full bg-accent-primary/60"
                      style={{ width: `${percent(epic.done, epic.total)}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
