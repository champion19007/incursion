// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { ENGINEERING_WORKFLOW, missingStates } from "./workflow-templates";

describe("engineering workflow", () => {
  it("adds only the states a project lacks, ignoring case", () => {
    const added = missingStates([{ name: "backlog" }, { name: "Todo" }, { name: "In Development " }]);
    expect(added.map((state) => state.name)).toEqual([
      "Unscheduled",
      "Ready for Development",
      "Ready for Review",
      "Ready for Deploy",
      "Completed",
    ]);
  });

  it("adds nothing the second time", () => {
    expect(missingStates(ENGINEERING_WORKFLOW)).toEqual([]);
  });
});
