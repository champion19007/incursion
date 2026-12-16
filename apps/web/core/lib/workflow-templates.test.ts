// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { boardStates, templatesToAdd, workflowNames } from "./workflow-templates";

const states = [
  { name: "Todo", default: true },
  { name: "Done" },
  { name: "Backlog", workflow: "Engineering" },
  { name: "Completed", workflow: "Engineering" },
  { name: "Backlog", workflow: "Marketing" },
];
const names = (list: { name: string }[]) => list.map((state) => state.name);

describe("workflows", () => {
  it("puts states without a workflow in Default", () => {
    expect(workflowNames(states)).toEqual(["Default", "Engineering", "Marketing"]);
  });

  it("shows only the chosen workflow's states on the board", () => {
    expect(names(boardStates(states, "Engineering"))).toEqual(["Backlog", "Completed"]);
  });

  it("falls back to the default state's workflow when none, or a gone one, is chosen", () => {
    expect(names(boardStates(states))).toEqual(["Todo", "Done"]);
    expect(names(boardStates(states, "Deleted"))).toEqual(["Todo", "Done"]);
  });

  it("offers only the templates a project does not have yet", () => {
    expect(templatesToAdd(states)).toEqual(["Feature Requests", "Bugs"]);
  });
});
