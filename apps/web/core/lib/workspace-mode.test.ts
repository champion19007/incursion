/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { isHiddenInMode, workspaceModeOf } from "./workspace-mode";

const ALL = ["work_items", "cycles", "modules", "views", "pages", "intake", "agile", "planning", "boards", "costs"];

describe("workspace mode", () => {
  it("treats a missing or unknown mode as Combined, which hides nothing", () => {
    expect(workspaceModeOf(undefined)).toBe("combined");
    expect(workspaceModeOf("huge")).toBe("combined");
    for (const key of ALL) expect(isHiddenInMode(undefined, key, ALL)).toBe(false);
  });

  it("shows each planning idea once in Startup and Enterprise", () => {
    // Startup plans with Cycles; the Jira-style backlog, goals, boards and costs go.
    expect(ALL.filter((key) => isHiddenInMode("startup", key, ALL))).toEqual(["agile", "planning", "boards", "costs"]);
    // Enterprise plans with Agile planning's sprints instead of Cycles.
    expect(ALL.filter((key) => isHiddenInMode("enterprise", key, ALL))).toEqual(["cycles"]);
  });

  it("never takes away a project's only sprint tool", () => {
    // Agile planning switched off in this project: Enterprise keeps Cycles.
    const noAgile = ALL.filter((key) => key !== "agile");
    expect(isHiddenInMode("enterprise", "cycles", noAgile)).toBe(false);
    // Cycles switched off: Startup keeps Agile planning.
    const noCycles = ALL.filter((key) => key !== "cycles");
    expect(isHiddenInMode("startup", "agile", noCycles)).toBe(false);
    // Extras with no replacement inside the project still go in Startup.
    expect(isHiddenInMode("startup", "boards", noCycles)).toBe(true);
  });
});
