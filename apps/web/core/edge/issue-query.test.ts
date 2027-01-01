/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { queryWorkItems } from "./issue-query";
import { toWorkItem, type TWorkItem } from "./mappers";

const item = (id: string, fields: Record<string, unknown>, stateGroup = "backlog"): TWorkItem =>
  toWorkItem(
    {
      id,
      project_id: "p1",
      sequence_id: Number(id.replace(/\D/g, "")),
      name: id,
      state_id: "s-backlog",
      priority: "none",
      label_ids: "[]",
      assignee_ids: "[]",
      parent_id: null,
      start_date: null,
      target_date: null,
      sort_order: 1,
      created_by: "u1",
      created_at: 1_700_000_000,
      updated_at: 1_700_000_000,
      ...fields,
    },
    { stateGroup }
  );

const items = [
  item("i1", { priority: "urgent", label_ids: '["bug","ui"]', target_date: "2026-03-01", sort_order: 3 }),
  item("i2", { priority: "low", assignee_ids: '["u2"]', target_date: "2026-05-01", sort_order: 1 }, "started"),
  item("i3", { priority: "high", parent_id: "i1", sort_order: 2 }),
];
const names = (list: unknown) => (list as TWorkItem[]).map((entry) => entry.id);

describe("work-item list query", () => {
  it("orders by the UI's keys", () => {
    expect(names(queryWorkItems(items, {}).results)).toEqual(["i2", "i3", "i1"]);
    expect(names(queryWorkItems(items, { order_by: "-priority" }).results)).toEqual(["i1", "i3", "i2"]);
    expect(names(queryWorkItems(items, { order_by: "-created_at" }).results)).toEqual(["i1", "i2", "i3"]);
  });

  it("filters with in, exact and range conditions, combined with and", () => {
    const filter = (filters: unknown) => names(queryWorkItems(items, { filters: JSON.stringify(filters) }).results);
    expect(new Set(filter({ priority__in: "urgent,high" }))).toEqual(new Set(["i1", "i3"]));
    expect(filter({ label_id__in: "ui" })).toEqual(["i1"]);
    expect(new Set(filter({ assignee_id__in: "None" }))).toEqual(new Set(["i1", "i3"]));
    expect(filter({ state_group__exact: "started" })).toEqual(["i2"]);
    expect(filter({ target_date__range: "2026-04-01,2026-06-01" })).toEqual(["i2"]);
    expect(filter({ and: [{ priority__in: "urgent,low" }, { label_id__in: "bug" }] })).toEqual(["i1"]);
    // Properties edge does not have yet match nothing rather than everything.
    expect(filter({ cycle_id__in: "c1" })).toEqual([]);
  });

  it("keeps only a cycle's or a module's work items when the page names one", () => {
    const scoped = [
      item("i1", { cycle_id: "c1", module_ids: '["m1"]' }),
      item("i2", { cycle_id: "c2", module_ids: '["m1","m2"]' }),
      item("i3", { cycle_id: null, module_ids: "[]" }),
    ];
    expect(names(queryWorkItems(scoped, { cycle: "c1" }).results)).toEqual(["i1"]);
    expect(new Set(names(queryWorkItems(scoped, { module: "m1" }).results))).toEqual(new Set(["i1", "i2"]));
    expect(names(queryWorkItems(scoped, { cycle: "c-empty" }).results)).toEqual([]);
    expect(queryWorkItems(scoped, {}).total_count).toBe(3);
  });

  it("can leave sub-items out", () => {
    expect(new Set(names(queryWorkItems(items, { sub_issue: "false" }).results))).toEqual(new Set(["i1", "i2"]));
    // Its parent is not in this list, so the sub-item shows.
    const high = { sub_issue: "false", filters: JSON.stringify({ priority__in: "high" }) };
    expect(names(queryWorkItems(items, high).results)).toEqual(["i3"]);
  });

  it("groups, putting an item in every group it belongs to and empty values under None", () => {
    const grouped = queryWorkItems(items, { group_by: "labels__id" }).results as Record<
      string,
      { results: TWorkItem[] }
    >;
    expect(new Set(Object.keys(grouped))).toEqual(new Set(["None", "bug", "ui"]));
    expect(new Set(names(grouped.None?.results))).toEqual(new Set(["i2", "i3"]));
  });

  it("groups by section, with None for the rest", () => {
    const some = [item("i1", { section_id: "s1" }), item("i2", {})];
    const grouped = queryWorkItems(some, { group_by: "section_id" }).results as Record<string, { results: unknown }>;
    expect(Object.fromEntries(Object.entries(grouped).map(([key, group]) => [key, names(group.results)]))).toEqual({
      s1: ["i1"],
      None: ["i2"],
    });
  });

  it("sub-groups within groups", () => {
    const response = queryWorkItems(items, { group_by: "state__group", sub_group_by: "priority" });
    const grouped = response.results as Record<
      string,
      { results: Record<string, { results: TWorkItem[] }>; total_results: number }
    >;
    expect(grouped.backlog?.total_results).toBe(2);
    expect(new Set(Object.keys(grouped.backlog?.results ?? {}))).toEqual(new Set(["high", "urgent"]));
    expect(response).toMatchObject({
      grouped_by: "state__group",
      sub_grouped_by: "priority",
      next_page_results: false,
    });
  });

  it("ignores a grouping it does not know", () => {
    expect(Array.isArray(queryWorkItems(items, { group_by: "estimate_point" }).results)).toBe(true);
  });
});
