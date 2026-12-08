// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { isAllWorkActive, isViewsActive, pinnedCount } from "./sidebar-sections";

describe("sidebar sections", () => {
  it("lights one of Views and All work, never both", () => {
    const all = "/demo/workspace-views/all-issues";
    const assigned = "/demo/workspace-views/assigned";
    expect([isAllWorkActive(all), isViewsActive(all)]).toEqual([true, false]);
    expect([isAllWorkActive(assigned), isViewsActive(assigned)]).toEqual([false, true]);
    expect([isAllWorkActive("/demo/projects"), isViewsActive("/demo/projects")]).toEqual([false, false]);
  });

  it("counts pinned things, not folders", () => {
    expect(pinnedCount([])).toBe(0);
    expect(pinnedCount([{ is_folder: true }, { is_folder: false }, {}])).toBe(2);
  });
});
