// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What the Objectives page (Shortcut's name for initiatives) shows, from
// GET /api/workspaces/:slug/initiatives (apps/edge/src/workspace/workspace-do.ts listInitiatives),
// with the linked epics' progress from GET /api/workspaces/:slug/epics (Modules are retired).

import type { TEpic } from "@/components/epics/epics-data";

/** An epic as an objective links it: done and total count its stories (Shortcut's Epic Progress). */
export type TLinkedEpic = {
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
export type THealth = "on_track" | "at_risk" | "off_track";
export type TUpdate = { id?: string; health: THealth; body: string; created_at: number; author: string | null };
export type TMilestone = { id: string; name: string; target_date: string | null; done: number };
export type TInitiative = {
  id: string;
  name: string;
  description: string;
  owner_id: string | null;
  status: "planned" | "active" | "completed";
  target_date: string | null;
  epic_ids: string[];
  /** Stories done and in all of the linked epics (withEpicProgress fills them in). */
  done: number;
  total: number;
  latest_update: TUpdate | null;
  milestones: TMilestone[];
  /** Unix seconds; older servers leave them out. */
  created_at?: number;
  updated_at?: number;
};
export type TData = { initiatives: TInitiative[] };

/** An epic as an objective lists it. */
export const toLinkedEpic = (epic: TEpic): TLinkedEpic => ({
  id: epic.id,
  name: epic.name,
  project_id: epic.project_id,
  identifier: epic.key,
  status: epic.state_group,
  start_date: epic.start_date,
  target_date: epic.target_date,
  done: epic.completed_stories,
  total: epic.stories,
});

/** Each objective's progress from its linked epics' stories. Older servers send no epic_ids. */
export const withEpicProgress = (initiatives: TInitiative[], epics: Map<string, TLinkedEpic>): TInitiative[] =>
  initiatives.map((initiative) => {
    const linked = (initiative.epic_ids ?? []).flatMap((id) => epics.get(id) ?? []);
    return {
      ...initiative,
      epic_ids: linked.map((epic) => epic.id),
      done: linked.reduce((sum, epic) => sum + epic.done, 0),
      total: linked.reduce((sum, epic) => sum + epic.total, 0),
    };
  });

/** Shortcut's objective states, in board order. */
export const STATES: { key: TInitiative["status"]; label: string }[] = [
  { key: "planned", label: "To Do" },
  { key: "active", label: "In Progress" },
  { key: "completed", label: "Done" },
];
export const STATE_LABEL = Object.fromEntries(STATES.map((state) => [state.key, state.label])) as Record<
  TInitiative["status"],
  string
>;

/** "none" is an objective nobody has posted an update on yet. */
export type THealthKey = THealth | "none";
export const HEALTHS: { key: THealthKey; label: string }[] = [
  { key: "none", label: "No Health" },
  { key: "on_track", label: "On Track" },
  { key: "at_risk", label: "At Risk" },
  { key: "off_track", label: "Off Track" },
];
export const HEALTH_LABEL = Object.fromEntries(HEALTHS.map((health) => [health.key, health.label])) as Record<
  THealthKey,
  string
>;
/** How an objective is going, from its latest update. */
export const healthOf = (initiative: TInitiative): THealthKey => initiative.latest_update?.health ?? "none";

/** The share done, in whole percent. */
export const percent = (done: number, total: number) => (total === 0 ? 0 : Math.round((done / total) * 100));
/** How many of an objective's milestones are done. */
export const milestonesDone = (initiative: TInitiative) => initiative.milestones.filter((m) => m.done === 1).length;

/** The projects (Shortcut's teams) of an objective's epics. */
export const teamsOf = (initiative: TInitiative, epics: Map<string, TLinkedEpic>) => [
  ...new Set(initiative.epic_ids.flatMap((id) => epics.get(id)?.project_id ?? [])),
];

export type TObjectiveFilter = {
  search: string;
  states: string[];
  healths: string[];
  teams: string[];
  /** Member ids, or "none" for objectives without an owner. */
  owners: string[];
};

/** Shortcut opens Objectives on the ones still to do or in progress. */
export const DEFAULT_OBJECTIVE_FILTER: TObjectiveFilter = {
  search: "",
  states: ["planned", "active"],
  healths: [],
  teams: [],
  owners: [],
};
export const EMPTY_OBJECTIVE_FILTER: TObjectiveFilter = { search: "", states: [], healths: [], teams: [], owners: [] };

const anyOf = (chosen: string[], values: string[]) =>
  chosen.length === 0 || values.some((value) => chosen.includes(value));

/** Objectives matching every filter that has a choice; an empty choice matches all. */
export function filterObjectives(
  initiatives: TInitiative[],
  filter: TObjectiveFilter,
  epics: Map<string, TLinkedEpic>
) {
  const search = filter.search.trim().toLocaleLowerCase();
  return initiatives.filter(
    (initiative) =>
      (search === "" || `${initiative.name} ${initiative.description}`.toLocaleLowerCase().includes(search)) &&
      anyOf(filter.states, [initiative.status]) &&
      anyOf(filter.healths, [healthOf(initiative)]) &&
      anyOf(filter.teams, teamsOf(initiative, epics)) &&
      anyOf(filter.owners, [initiative.owner_id ?? "none"])
  );
}

export type TObjectiveGroupBy = "none" | "state" | "health" | "owner";

/** Objectives in table groups, in the order of the groups' options; empty groups are left out. */
export function groupObjectives(
  initiatives: TInitiative[],
  by: TObjectiveGroupBy,
  ownerName: (id: string | null) => string
): { key: string; label: string; items: TInitiative[] }[] {
  if (by === "none") return [{ key: "all", label: "All objectives", items: initiatives }];
  const groups =
    by === "state"
      ? STATES.map((state) => ({ key: state.key, label: state.label, of: (i: TInitiative) => i.status === state.key }))
      : by === "health"
        ? HEALTHS.map((health) => ({
            key: health.key,
            label: health.label,
            of: (i: TInitiative) => healthOf(i) === health.key,
          }))
        : [...new Set(initiatives.map((i) => i.owner_id))].map((owner) => ({
            key: owner ?? "none",
            label: ownerName(owner),
            of: (i: TInitiative) => i.owner_id === owner,
          }));
  return groups
    .map((group) => ({ key: group.key, label: group.label, items: initiatives.filter(group.of) }))
    .filter((group) => group.items.length > 0);
}
