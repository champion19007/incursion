// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { columnsShown } from "@/components/common/display-columns";
import {
  DEFAULT_OBJECTIVE_FILTER,
  EMPTY_OBJECTIVE_FILTER,
  filterObjectives,
  groupObjectives,
  type TInitiative,
  type TLinkedEpic,
  withEpicProgress,
} from "./objectives-data";

const objective = (id: string, change: Partial<TInitiative> = {}): TInitiative => ({
  id,
  name: id,
  description: "",
  owner_id: null,
  status: "planned",
  target_date: null,
  epic_ids: [],
  done: 0,
  total: 0,
  latest_update: null,
  milestones: [],
  ...change,
});
const update = (health: "on_track" | "at_risk") => ({ health, body: "", created_at: 1, author: null });
const epics = new Map<string, TLinkedEpic>([
  [
    "m1",
    {
      id: "m1",
      name: "Payments",
      project_id: "p1",
      identifier: "PAY-1",
      status: "",
      start_date: null,
      target_date: null,
      done: 2,
      total: 5,
    },
  ],
]);

const ids = (list: TInitiative[]) => list.map((item) => item.id);

describe("objectives", () => {
  const all = [
    objective("billing", { status: "active", owner_id: "u1", epic_ids: ["m1"], latest_update: update("at_risk") }),
    objective("docs", { latest_update: update("on_track") }),
    objective("launched", { status: "completed" }),
  ];

  it("opens on to do and in progress, like Shortcut", () => {
    expect(ids(filterObjectives(all, DEFAULT_OBJECTIVE_FILTER, epics))).toEqual(["billing", "docs"]);
    expect(filterObjectives(all, EMPTY_OBJECTIVE_FILTER, epics)).toHaveLength(3);
  });

  it("filters by health (none for no update), team, owner and text", () => {
    const by = (change: Partial<typeof EMPTY_OBJECTIVE_FILTER>) =>
      ids(filterObjectives(all, { ...EMPTY_OBJECTIVE_FILTER, ...change }, epics));
    expect(by({ healths: ["none"] })).toEqual(["launched"]);
    expect(by({ healths: ["at_risk", "on_track"] })).toEqual(["billing", "docs"]);
    expect(by({ teams: ["p1"] })).toEqual(["billing"]);
    expect(by({ owners: ["none"] })).toEqual(["docs", "launched"]);
    expect(by({ search: "DOC" })).toEqual(["docs"]);
  });

  it("groups in option order and leaves out empty groups", () => {
    const groups = groupObjectives(all, "state", () => "");
    expect(groups.map((g) => [g.label, ids(g.items)])).toEqual([
      ["To Do", ["docs"]],
      ["In Progress", ["billing"]],
      ["Done", ["launched"]],
    ]);
    expect(groupObjectives(all, "health", () => "").map((g) => g.label)).toEqual(["No Health", "On Track", "At Risk"]);
    expect(groupObjectives(all, "owner", (id) => id ?? "No Owner").map((g) => g.label)).toEqual(["u1", "No Owner"]);
  });
});

describe("display columns", () => {
  it("keeps locked columns, and each column's override or else its default", () => {
    const columns = [
      { key: "name", label: "Name", locked: true },
      { key: "owners", label: "Owners", shown: true },
      { key: "state", label: "State" },
    ];
    expect(columnsShown(columns, {}).map((c) => c.key)).toEqual(["name", "owners"]);
    expect(columnsShown(columns, { name: false, owners: false, state: true }).map((c) => c.key)).toEqual([
      "name",
      "state",
    ]);
  });

  it("takes progress and teams from linked epics, dropping ones it cannot see", () => {
    const [billing] = withEpicProgress([objective("billing", { epic_ids: ["m1", "gone"] })], epics);
    expect(billing).toMatchObject({ epic_ids: ["m1"], done: 2, total: 5 });
  });
});
