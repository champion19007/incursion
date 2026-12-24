// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { chartsOn } from "./report-charts";

describe("report charts", () => {
  it("starts with the core charts on", () => {
    expect(chartsOn(null)).toEqual(["created_completed", "velocity", "burndown", "cumulative_flow", "gantt"]);
  });

  it("keeps an empty choice empty and drops charts that no longer exist", () => {
    expect(chartsOn("")).toEqual([]);
    expect(chartsOn("burndown,retired_chart,burndown")).toEqual(["burndown"]);
  });

  it("keeps the order the person chose", () => {
    expect(chartsOn("gantt,velocity")).toEqual(["gantt", "velocity"]);
  });
});
