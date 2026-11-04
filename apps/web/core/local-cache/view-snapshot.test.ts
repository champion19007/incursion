/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { sortBy } from "lodash-es";
import { describe, expect, it } from "vitest";
import type { TIssuesResponse } from "@plane/types";
import { buildViewKey, fromViewSkeleton, skeletonIssueIds, toViewSkeleton } from "./view-snapshot";

const issue = (id: string) => ({ id, name: `Item ${id}` });
const base = { grouped_by: "", next_cursor: "50:1:0", prev_cursor: "", next_page_results: false };

describe("view snapshots", () => {
  it("round-trips a flat response", () => {
    const response = { ...base, results: [issue("a"), issue("b")], total_count: 2, total_results: 2 } as never;
    const { skeleton, issues } = toViewSkeleton(response);
    expect(skeleton.results).toEqual(["a", "b"]);
    expect(issues.map((row) => row.id)).toEqual(["a", "b"]);
    const rows = new Map(issues.map((row) => [row.id, row]));
    expect(fromViewSkeleton(skeleton, rows).response).toEqual(response);
  });

  it("round-trips grouped and sub-grouped responses", () => {
    const grouped = {
      ...base,
      total_count: 3,
      results: {
        todo: { results: [issue("a"), issue("b")], total_results: 2 },
        done: { results: [issue("c")], total_results: 1 },
      },
    } as unknown as TIssuesResponse;
    const subGrouped = {
      ...base,
      total_count: 2,
      results: {
        todo: {
          total_results: 2,
          results: {
            high: { results: [issue("a")], total_results: 1 },
            low: { results: [issue("b")], total_results: 1 },
          },
        },
      },
    } as unknown as TIssuesResponse;

    for (const response of [grouped, subGrouped]) {
      const { skeleton, issues } = toViewSkeleton(response);
      expect(JSON.stringify(skeleton)).not.toContain("Item");
      const rebuilt = fromViewSkeleton(skeleton, new Map(issues.map((row) => [row.id, row]))).response;
      expect(rebuilt.results).toEqual(response.results);
    }
    expect(sortBy(skeletonIssueIds(toViewSkeleton(subGrouped).skeleton))).toEqual(["a", "b"]);
  });

  it("uses the newest row and drops ids without a row", () => {
    const response = {
      ...base,
      total_count: 3,
      results: {
        todo: { results: [issue("a"), issue("b")], total_results: 2 },
        done: { results: [issue("c")], total_results: 1 },
      },
    } as unknown as TIssuesResponse;
    const { skeleton } = toViewSkeleton(response);
    const rows = new Map([
      ["a", { id: "a", name: "Renamed" }],
      ["c", issue("c")],
    ]);
    const { response: rebuilt, missing } = fromViewSkeleton(skeleton, rows);
    expect(missing).toBe(1);
    expect(rebuilt.total_count).toBe(2);
    expect(rebuilt.results).toEqual({
      todo: { results: [{ id: "a", name: "Renamed" }], total_results: 1 },
      done: { results: [issue("c")], total_results: 1 },
    });
  });

  it("builds keys that ignore the cursor and key order", () => {
    expect(buildViewKey({ group_by: "state", order_by: "-created_at", cursor: "50:0:0" })).toBe(
      buildViewKey({ order_by: "-created_at", group_by: "state", cursor: "50:1:0" })
    );
    expect(buildViewKey({ group_by: "state" })).not.toBe(buildViewKey({ group_by: "priority" }));
  });
});
