/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import type { TIssue } from "@incursion/types";
import { openBlockers, staleness } from "./card-signals";

const item = (id: string, group: string | null) => ({ id, state__group: group }) as TIssue;
const groupOf = (issue: TIssue) => issue.state__group;

describe("openBlockers", () => {
  it("counts only blockers and blocked items that are not completed or cancelled", () => {
    const result = openBlockers(
      {
        blocked_by: [item("a", "started"), item("b", "completed"), item("c", "cancelled"), item("d", null)],
        blocking: [item("e", "backlog"), item("f", "completed")],
      },
      groupOf
    );
    expect(result.blockedBy.map((issue) => issue.id)).toEqual(["a", "d"]);
    expect(result.blocks).toBe(1);
    expect(openBlockers(undefined, groupOf)).toEqual({ blockedBy: [], blocks: 0 });
  });
});

describe("staleness", () => {
  const now = Date.parse("2026-11-27T12:00:00Z");
  const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();

  it("fades started items more the longer they go without an update", () => {
    expect(staleness("started", daysAgo(6), now)).toBeUndefined();
    expect(staleness("started", daysAgo(7), now)).toEqual({
      days: 7,
      className: "opacity-85",
      title: "No update for 7 days",
    });
    expect(staleness("started", daysAgo(15), now)?.className).toBe("opacity-70");
    expect(staleness("started", daysAgo(15), now)?.title).toBe("No update for 15 days");
    expect(staleness("started", daysAgo(28), now)?.className).toBe("opacity-55");
    expect(staleness("started", daysAgo(400), now)?.className).toBe("opacity-55");
  });

  it("never fades items outside the started state", () => {
    for (const group of ["backlog", "unstarted", "completed", "cancelled", null])
      expect(staleness(group, daysAgo(60), now)).toBeUndefined();
    expect(staleness("started", null, now)).toBeUndefined();
  });
});
