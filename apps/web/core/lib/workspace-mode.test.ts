/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { SIDEBAR_AGILE_VIEWS, modeKind, newProjectFeatures, workspaceModeOf } from "./workspace-mode";

describe("workspace mode", () => {
  it("reads the stored values as Simple or Agile; the old default behaves as Agile", () => {
    expect(modeKind("startup")).toBe("simple");
    expect(modeKind("enterprise")).toBe("agile");
    expect(modeKind("combined")).toBe("agile");
    expect(modeKind(undefined)).toBe("agile");
    expect(workspaceModeOf("huge")).toBe("combined");
  });

  it("starts a project made in Simple with only work items, pages and intake", () => {
    const simple = newProjectFeatures("startup");
    expect(Object.values(simple).every((on) => on === false)).toBe(true);
    expect(Object.keys(simple)).toContain("cycle_view");
    expect(Object.keys(simple)).not.toContain("page_view");
    expect(Object.keys(simple)).not.toContain("inbox_view");
  });

  it("leaves a project made in the Project manager layout on the server's defaults", () => {
    expect(newProjectFeatures("enterprise")).toEqual({});
  });

  it("lists only the agile views that repeat nothing else in the sidebar", () => {
    expect([...SIDEBAR_AGILE_VIEWS]).toEqual(["backlog", "epics", "status", "reports"]);
  });
});
