// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import type { IIssueDisplayProperties } from "@incursion/types";
import { saidByBoard, shownProperties } from "./shown-properties";

type TValues = Parameters<typeof shownProperties>[1];

const ALL = {
  state: true,
  assignee: true,
  priority: true,
  start_date: true,
  due_date: true,
  modules: true,
  cycle: true,
  estimate: true,
  labels: true,
  key: true,
} as IIssueDisplayProperties;

const EMPTY: TValues = {
  priority: "none",
  start_date: null,
  target_date: null,
  module_ids: [],
  cycle_id: null,
  estimate_point: null,
  label_ids: [],
};

describe("properties shown on a row", () => {
  it("leaves out chosen properties that have no value, but keeps state and assignee", () => {
    const shown = shownProperties(ALL, { ...EMPTY });
    expect(shown.state).toBe(true);
    expect(shown.assignee).toBe(true);
    expect(shown.key).toBe(true);
    for (const key of ["priority", "start_date", "due_date", "modules", "cycle", "estimate", "labels"] as const)
      expect(shown[key]).toBe(false);
  });

  it("shows a property once it has a value, and never one the person turned off", () => {
    const filled: TValues = {
      priority: "high",
      start_date: "2026-11-01",
      target_date: "2026-11-30",
      module_ids: ["m1"],
      cycle_id: "c1",
      estimate_point: "e1",
      label_ids: ["l1"],
    };
    expect(shownProperties(ALL, { ...filled })).toMatchObject({ priority: true, due_date: true, labels: true });
    expect(shownProperties({ ...ALL, labels: false }, { ...filled }).labels).toBe(false);
  });
});

describe("properties the board already says", () => {
  it("are the ones its columns and swimlanes are grouped by, and the cycle on a cycle's page", () => {
    expect(saidByBoard("state", null, false)).toEqual(["state"]);
    expect(saidByBoard("state", "priority", true)).toEqual(["state", "priority", "cycle"]);
  });

  it("are never ones an item can have several of", () => {
    expect(saidByBoard("labels", "assignees", false)).toEqual([]);
    expect(saidByBoard(null, undefined, false)).toEqual([]);
  });
});
