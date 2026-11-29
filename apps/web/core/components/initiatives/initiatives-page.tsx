/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { ArrowRight, X } from "lucide-react";
import { EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { cn, renderFormattedPayloadDate } from "@plane/utils";
import { FieldColumn, FieldTile, FieldTileGroup } from "@/components/common/field-tile";
import { LabelledControl } from "@/components/common/labelled-control";
import { DateDropdown } from "@/components/dropdowns/date";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { useMember } from "@/hooks/store/use-member";

type TModule = {
  id: string;
  name: string;
  project_id: string;
  identifier: string;
  status: string;
  start_date: string | null;
  target_date: string | null;
  done: number;
  total: number;
};
type THealth = "on_track" | "at_risk" | "off_track";
type TUpdate = { id?: string; health: THealth; body: string; created_at: number; author: string | null };
type TMilestone = { id: string; name: string; target_date: string | null; done: number };
type TInitiative = {
  id: string;
  name: string;
  description: string;
  owner_id: string | null;
  status: "planned" | "active" | "completed";
  target_date: string | null;
  module_ids: string[];
  done: number;
  total: number;
  latest_update: TUpdate | null;
  milestones: TMilestone[];
};
type TData = { initiatives: TInitiative[]; modules: TModule[] };

const STATUS: Record<TInitiative["status"], string> = { planned: "Planned", active: "Active", completed: "Completed" };
const HEALTH: Record<THealth, { label: string; className: string }> = {
  on_track: { label: "On track", className: "bg-success-subtle text-success-primary" },
  at_risk: { label: "At risk", className: "bg-warning-subtle text-warning-primary" },
  off_track: { label: "Off track", className: "bg-danger-subtle text-danger-primary" },
};
const DAY = 24 * 60 * 60 * 1000;
const time = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
const percent = (done: number, total: number) => (total === 0 ? 0 : Math.round((done / total) * 100));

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

/** Workspace > Initiatives: goals above modules from any project, with health updates, milestones and a roadmap (as in Linear). */
export const InitiativesPage = observer(function InitiativesPage({ workspaceSlug }: { workspaceSlug: string }) {
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/initiatives`;
  const data = useSWR(["initiatives", workspaceSlug], async () => (await api(base)) as unknown as TData);
  const {
    workspace: { getWorkspaceMemberDetails },
  } = useMember();
  const [view, setView] = useState<"list" | "roadmap">("list");
  const [editing, setEditing] = useState<Partial<TInitiative> | null>(null);
  const [updating, setUpdating] = useState<{ id: string; health: THealth; body: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; updates: TUpdate[] } | null>(null);
  const [milestoneDraft, setMilestoneDraft] = useState<Record<string, { name: string; date: string }>>({});

  const refresh = () => data.mutate();
  const nameOf = (userId: string | null) =>
    (userId && getWorkspaceMemberDetails(userId)?.member?.display_name) || "No owner";

  const save = async () => {
    if (!editing?.name?.trim()) return;
    const body = {
      name: editing.name,
      description: editing.description ?? "",
      status: editing.status ?? "planned",
      target_date: editing.target_date || null,
      owner_id: editing.owner_id || null,
      module_ids: editing.module_ids ?? [],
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
    if (saved) setMilestoneDraft({ ...milestoneDraft, [initiativeId]: { name: "", date: "" } });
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
      !window.confirm(
        "Delete this initiative with its updates and milestones? Its modules stay. This cannot be undone."
      )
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

  const modules = data.data?.modules ?? [];
  const initiatives = data.data?.initiatives ?? [];
  const moduleById = new Map(modules.map((module) => [module.id, module]));

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* Shortcut-style page header: bold title, then a labelled control row (as on Insights). */}
      <header className="flex shrink-0 flex-col gap-2 px-5 pt-4 pb-3">
        <h1 className="text-18 font-bold">Initiatives</h1>
        <div className="flex items-end gap-3">
          <LabelledControl label="View">
            <div className="flex h-[30px] items-center gap-1 rounded-md bg-layer-3 p-1">
              {(["list", "roadmap"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={view === option}
                  onClick={() => setView(option)}
                  className={`h-full rounded-sm px-2.5 text-12 font-semibold ${view === option ? "bg-layer-transparent-active text-primary" : "text-secondary hover:text-primary"}`}
                >
                  {option === "list" ? "List" : "Roadmap"}
                </button>
              ))}
            </div>
          </LabelledControl>
          <div className="ml-auto">
            <Button variant="primary" size="lg" onClick={() => setEditing({ status: "planned", module_ids: [] })}>
              New initiative
            </Button>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-auto px-5 pb-5">
        {view === "roadmap" ? (
          <Roadmap modules={modules} initiatives={initiatives} />
        ) : initiatives.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
            <h2 className="text-18 font-bold text-primary">Plan the big goals</h2>
            <p className="text-13 text-secondary">
              An initiative groups modules from any project under one goal, with an owner, a status, a target date,
              health updates and milestones.
            </p>
            <Button variant="primary" size="sm" onClick={() => setEditing({ status: "planned", module_ids: [] })}>
              Create the first initiative
            </Button>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {initiatives.map((initiative) => (
              <li key={initiative.id} className="rounded-lg border border-subtle bg-layer-1 p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-14 font-bold text-primary">{initiative.name}</h2>
                  <span className="rounded-sm border border-subtle px-1.5 text-11 text-secondary">
                    {STATUS[initiative.status]}
                  </span>
                  {initiative.latest_update && (
                    <span className={`rounded-sm px-1.5 text-11 ${HEALTH[initiative.latest_update.health].className}`}>
                      {HEALTH[initiative.latest_update.health].label}
                    </span>
                  )}
                  <span className="text-12 text-secondary">{nameOf(initiative.owner_id)}</span>
                  {initiative.target_date && (
                    <span className="text-12 text-secondary">Target {initiative.target_date}</span>
                  )}
                  <span className="ml-auto text-12 text-secondary">
                    {percent(initiative.done, initiative.total)}% · {initiative.done}/{initiative.total} done
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setUpdating({ id: initiative.id, health: "on_track", body: "" })}
                  >
                    Post update
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setEditing(initiative)}>
                    Edit
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => void remove(initiative.id)}>
                    Delete
                  </Button>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-layer-1">
                  <div
                    className="h-full bg-accent-primary"
                    style={{ width: `${percent(initiative.done, initiative.total)}%` }}
                  />
                </div>
                {initiative.description && <p className="mt-2 text-13 text-secondary">{initiative.description}</p>}
                {initiative.latest_update && (
                  <p className="mt-2 text-13">
                    <span className="text-secondary">
                      {initiative.latest_update.author ?? "Someone"},{" "}
                      {new Date(initiative.latest_update.created_at * 1000).toLocaleDateString()}:{" "}
                    </span>
                    {initiative.latest_update.body || HEALTH[initiative.latest_update.health].label}{" "}
                    <button
                      type="button"
                      className="text-12 text-accent-primary"
                      onClick={() => void toggleHistory(initiative.id)}
                    >
                      {history?.id === initiative.id ? "Hide updates" : "All updates"}
                    </button>
                  </p>
                )}
                {history?.id === initiative.id && (
                  <ul className="mt-2 flex flex-col gap-1 border-l border-subtle pl-3">
                    {history.updates.map((update) => (
                      <li key={update.id ?? update.created_at} className="text-12">
                        <span className={`mr-2 rounded-sm px-1 ${HEALTH[update.health].className}`}>
                          {HEALTH[update.health].label}
                        </span>
                        <span className="text-secondary">
                          {update.author ?? "Someone"}, {new Date(update.created_at * 1000).toLocaleDateString()}:{" "}
                        </span>
                        {update.body}
                      </li>
                    ))}
                  </ul>
                )}
                <ul className="mt-2 flex flex-wrap gap-2">
                  {initiative.module_ids.map((id) => {
                    const module = moduleById.get(id);
                    return module ? (
                      <li key={id} className="rounded-sm bg-layer-1 px-2 py-0.5 text-12">
                        {module.identifier} · {module.name} · {percent(module.done, module.total)}%
                      </li>
                    ) : null;
                  })}
                </ul>
                <div className="mt-3">
                  <h3 className="text-11 font-semibold text-tertiary">Milestones</h3>
                  <ul className="mt-1 flex flex-col gap-1">
                    {initiative.milestones.map((milestone) => (
                      <li key={milestone.id} className="flex items-center gap-2 text-13">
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
                        <span className={milestone.done ? "text-secondary line-through" : ""}>{milestone.name}</span>
                        {milestone.target_date && (
                          <span className="text-12 text-secondary">{milestone.target_date}</span>
                        )}
                        <button
                          type="button"
                          className="text-12 text-tertiary hover:text-primary"
                          onClick={() =>
                            void milestoneCall(`${base}/${initiative.id}/milestones/${milestone.id}`, "DELETE")
                          }
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                  <form
                    className="mt-1 flex items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void addMilestone(initiative.id);
                    }}
                  >
                    <input
                      value={milestoneDraft[initiative.id]?.name ?? ""}
                      onChange={(event) => setDraft(initiative.id, { name: event.target.value })}
                      placeholder="New milestone"
                      aria-label="New milestone name"
                      className="w-48 rounded-md border border-subtle bg-transparent px-2 py-1 text-12"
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
                </div>
              </li>
            ))}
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
              <p className="text-13 text-secondary">Tell the team how this initiative is going.</p>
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
            aria-label={editing.id ? "Edit initiative" : "New initiative"}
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
                  {editing.id ? "Edit initiative" : "Create initiative"}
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
                    <h4 className="text-14 font-bold text-primary">Modules</h4>
                    <p className="text-12 text-secondary">
                      Pick the modules, from any project, that deliver this goal.
                    </p>
                  </div>
                  {modules.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-subtle px-3 py-4 text-center text-13 text-secondary">
                      No modules in your projects yet. Create one in a project, then link it here.
                    </p>
                  ) : (
                    <ul className="flex max-h-48 flex-col gap-0.5 overflow-auto">
                      {modules.map((module) => {
                        const checked = editing.module_ids?.includes(module.id) ?? false;
                        return (
                          <li key={module.id}>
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
                                    module_ids: event.target.checked
                                      ? [...(editing.module_ids ?? []), module.id]
                                      : (editing.module_ids ?? []).filter((id) => id !== module.id),
                                  })
                                }
                              />
                              <span className="rounded-sm bg-layer-2 px-1.5 text-11 font-semibold text-secondary">
                                {module.identifier}
                              </span>
                              <span className="truncate font-semibold text-primary">{module.name}</span>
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
                  An initiative is a big goal. It groups modules from any project, with an owner, a target date and
                  regular health updates.
                </p>
                <FieldTileGroup>
                  <FieldTile label="Status">
                    <select
                      value={editing.status ?? "planned"}
                      onChange={(event) =>
                        setEditing({ ...editing, status: event.target.value as TInitiative["status"] })
                      }
                      className="w-full cursor-pointer bg-transparent text-13 font-bold text-primary focus:outline-none"
                    >
                      {Object.entries(STATUS).map(([value, label]) => (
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
                    {editing.id ? "Save initiative" : "Create initiative"}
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

/** Modules with dates on a month timeline, grouped by initiative (with its milestones), then the rest. */
function Roadmap({ modules, initiatives }: { modules: TModule[]; initiatives: TInitiative[] }) {
  const dated = modules.filter((module) => module.start_date || module.target_date);
  const milestoneDates = initiatives.flatMap((initiative) =>
    initiative.milestones.filter((milestone) => milestone.target_date).map((milestone) => time(milestone.target_date!))
  );
  if (dated.length === 0 && milestoneDates.length === 0) {
    return (
      <p className="text-13 text-secondary">
        Give modules a start or target date, or initiatives dated milestones, to see them on the roadmap.
      </p>
    );
  }
  const starts = [...dated.map((module) => time(module.start_date ?? module.target_date!)), ...milestoneDates];
  const ends = [...dated.map((module) => time(module.target_date ?? module.start_date!)), ...milestoneDates];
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
  const today = Date.now();
  const groups = [
    ...initiatives.map((initiative) => ({
      key: initiative.id,
      title: initiative.name,
      milestones: initiative.milestones.filter((milestone) => milestone.target_date),
      rows: dated.filter((module) => initiative.module_ids.includes(module.id)),
    })),
    {
      key: "rest",
      title: "Not in an initiative",
      milestones: [] as TMilestone[],
      rows: dated.filter((module) => !initiatives.some((initiative) => initiative.module_ids.includes(module.id))),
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
          {group.rows.map((module) => {
            const start = time(module.start_date ?? module.target_date!);
            const end = time(module.target_date ?? module.start_date!) + DAY;
            return (
              <div key={module.id} className="flex h-8 items-center">
                <div className="w-56 shrink-0 truncate pr-2 text-13" title={`${module.identifier} · ${module.name}`}>
                  {module.identifier} · {module.name}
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
                    title={`${module.start_date ?? "?"} → ${module.target_date ?? "?"} · ${percent(module.done, module.total)}% done`}
                  >
                    <div
                      className="h-full bg-accent-primary/60"
                      style={{ width: `${percent(module.done, module.total)}%` }}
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
