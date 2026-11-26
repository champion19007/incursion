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
import { AppSidebarToggleButton } from "@/components/sidebar/sidebar-toggle-button";
import { useAppTheme } from "@/hooks/store/use-app-theme";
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
    workspace: { workspaceMemberIds, getWorkspaceMemberDetails },
  } = useMember();
  const [view, setView] = useState<"list" | "roadmap">("list");
  const { sidebarCollapsed } = useAppTheme();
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
      <header className="flex h-header shrink-0 items-center gap-3 border-b border-subtle px-4">
        {sidebarCollapsed && (
          <div className="-ml-2 shrink-0 [&>button]:size-11 md:[&>button]:size-6">
            <AppSidebarToggleButton />
          </div>
        )}
        <h1 className="hidden text-14 font-medium sm:block">Initiatives</h1>
        <div className="flex gap-1">
          {(["list", "roadmap"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={view === option}
              onClick={() => setView(option)}
              className={`rounded-sm px-2 py-1 text-13 ${view === option ? "bg-layer-1 text-primary" : "text-secondary hover:text-primary"}`}
            >
              {option === "list" ? "List" : "Roadmap"}
            </button>
          ))}
        </div>
        <div className="ml-auto">
          <Button variant="primary" size="sm" onClick={() => setEditing({ status: "planned", module_ids: [] })}>
            New initiative
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-4">
        {view === "roadmap" ? (
          <Roadmap modules={modules} initiatives={initiatives} />
        ) : initiatives.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
            <h2 className="text-16 font-semibold text-primary">Plan the big goals</h2>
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
              <li key={initiative.id} className="rounded-md border border-subtle p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-14 font-medium">{initiative.name}</h2>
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
                  <h3 className="text-12 font-medium text-secondary">Milestones</h3>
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

      {updating && (
        <div
          className="fixed inset-0 z-30 grid place-items-center bg-backdrop p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Post an update"
        >
          <div className="flex w-full max-w-lg flex-col gap-3 rounded-lg border border-subtle bg-surface-1 p-5">
            <div className="flex gap-2">
              {(Object.keys(HEALTH) as THealth[]).map((health) => (
                <button
                  key={health}
                  type="button"
                  aria-pressed={updating.health === health}
                  onClick={() => setUpdating({ ...updating, health })}
                  className={`rounded-sm px-2 py-1 text-13 ${updating.health === health ? HEALTH[health].className : "text-secondary"}`}
                >
                  {HEALTH[health].label}
                </button>
              ))}
            </div>
            <textarea
              value={updating.body}
              onChange={(event) => setUpdating({ ...updating, body: event.target.value })}
              placeholder="What changed since the last update, and what is next"
              aria-label="Update"
              rows={4}
              className="rounded-md border border-subtle bg-transparent px-3 py-2 text-13"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setUpdating(null)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={() => void postUpdate()}>
                Post
              </Button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-30 grid place-items-center bg-backdrop p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editing.id ? "Edit initiative" : "New initiative"}
        >
          <div className="flex w-full max-w-lg flex-col gap-3 rounded-lg border border-subtle bg-surface-1 p-5">
            <input
              value={editing.name ?? ""}
              onChange={(event) => setEditing({ ...editing, name: event.target.value })}
              placeholder="Initiative name, e.g. Launch billing"
              aria-label="Initiative name"
              className="rounded-md border border-subtle bg-transparent px-3 py-2 text-14"
            />
            <textarea
              value={editing.description ?? ""}
              onChange={(event) => setEditing({ ...editing, description: event.target.value })}
              placeholder="What it achieves and why"
              aria-label="Description"
              rows={3}
              className="rounded-md border border-subtle bg-transparent px-3 py-2 text-13"
            />
            <div className="flex flex-wrap gap-3">
              <label className="flex flex-col gap-1 text-12 text-secondary">
                Status
                <select
                  value={editing.status ?? "planned"}
                  onChange={(event) => setEditing({ ...editing, status: event.target.value as TInitiative["status"] })}
                  className="rounded-md border border-subtle bg-transparent px-2 py-1.5 text-13 text-primary"
                >
                  {Object.entries(STATUS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-12 text-secondary">
                Owner
                <select
                  value={editing.owner_id ?? ""}
                  onChange={(event) => setEditing({ ...editing, owner_id: event.target.value || null })}
                  className="rounded-md border border-subtle bg-transparent px-2 py-1.5 text-13 text-primary"
                >
                  <option value="">No owner</option>
                  {(workspaceMemberIds ?? []).map((userId) => (
                    <option key={userId} value={userId}>
                      {nameOf(userId)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-12 text-secondary">
                Target date
                <input
                  type="date"
                  value={editing.target_date ?? ""}
                  onChange={(event) => setEditing({ ...editing, target_date: event.target.value })}
                  className="rounded-md border border-subtle bg-transparent px-2 py-1 text-13 text-primary"
                />
              </label>
            </div>
            <fieldset className="flex max-h-48 flex-col gap-1 overflow-auto">
              <legend className="mb-1 text-12 text-secondary">Modules</legend>
              {modules.length === 0 && <p className="text-12 text-secondary">No modules in your projects yet.</p>}
              {modules.map((module) => (
                <label key={module.id} className="flex items-center gap-2 text-13">
                  <input
                    type="checkbox"
                    checked={editing.module_ids?.includes(module.id) ?? false}
                    onChange={(event) =>
                      setEditing({
                        ...editing,
                        module_ids: event.target.checked
                          ? [...(editing.module_ids ?? []), module.id]
                          : (editing.module_ids ?? []).filter((id) => id !== module.id),
                      })
                    }
                  />
                  {module.identifier} · {module.name}
                </label>
              ))}
            </fieldset>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={() => void save()} disabled={!editing.name?.trim()}>
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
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
