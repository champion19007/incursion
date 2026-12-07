// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { createActionFor } from "./create-action";

const P = "/demo/projects/p1";

describe("sidebar create button", () => {
  it("makes the thing the page lists", () => {
    expect(createActionFor(`${P}/cycles/`, { projectId: "p1" }).kind).toBe("cycle");
    expect(createActionFor(`${P}/modules`, { projectId: "p1" }).kind).toBe("module");
    expect(createActionFor(`${P}/views/`, { projectId: "p1" }).kind).toBe("view");
    expect(createActionFor(`${P}/pages/`, { projectId: "p1" }).kind).toBe("page");
  });

  it("adds a work item to the cycle or module being viewed", () => {
    expect(createActionFor(`${P}/cycles/c1/`, { projectId: "p1", cycleId: "c1" })).toEqual({
      kind: "work_item",
      label: "New work item in cycle",
    });
    expect(createActionFor(`${P}/modules/m1/`, { projectId: "p1", moduleId: "m1" }).label).toBe(
      "New work item in module"
    );
  });

  it("offers a new project on the projects list", () => {
    expect(createActionFor("/demo/projects/", {})).toEqual({ kind: "project", label: "New project" });
  });

  it("falls back to a plain work item elsewhere", () => {
    expect(createActionFor("/demo/", {})).toEqual({ kind: "work_item", label: "New work item" });
    expect(createActionFor(`${P}/issues/`, { projectId: "p1" }).kind).toBe("work_item");
    // An open view or page is not its list.
    expect(createActionFor(`${P}/views/v1`, { projectId: "p1", viewId: "v1" }).kind).toBe("work_item");
  });
});
