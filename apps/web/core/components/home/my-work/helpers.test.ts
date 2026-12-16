/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "@/edge/adapter";
import { createTestEdge } from "@/edge/test-utils";
import { openChecklistItems } from "./checklist-query";
import {
  dayLabel,
  filterActivity,
  groupByDay,
  groupOpenWork,
  isOverdue,
  mergeActivity,
  upcomingDue,
  type TActivityEntry,
  type TMyWorkItem,
} from "./helpers";

const item = (id: string, group: string, target_date: string | null = null, sequence_id = 1): TMyWorkItem => ({
  id,
  name: id,
  project_id: "p",
  sequence_id,
  state_id: null,
  state__group: group,
  target_date,
});

// Local time, so the day maths does not depend on the machine's time zone.
const NOW = new Date(2026, 10, 28, 15, 0);

describe("my open work", () => {
  const items = [item("a", "backlog"), item("b", "started"), item("c", "unstarted"), item("d", "completed")];

  it("shows to do and in progress by default, in progress first", () => {
    expect(groupOpenWork(items, "todo_and_started").map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["In progress", ["b"]],
      ["To do", ["c"]],
    ]);
  });

  it("narrows to in progress, or widens to everything open but never finished work", () => {
    expect(groupOpenWork(items, "started").map((g) => g.group)).toEqual(["started"]);
    expect(groupOpenWork(items, "open").map((g) => g.group)).toEqual(["started", "unstarted", "backlog"]);
  });

  it("leaves out empty groups and can read the group from the state store", () => {
    expect(groupOpenWork([item("x", "unstarted")], "open").map((g) => g.group)).toEqual(["unstarted"]);
    expect(groupOpenWork([item("x", "backlog")], "open", () => "started").map((g) => g.group)).toEqual(["started"]);
  });
});

describe("upcoming due dates", () => {
  const items = [
    item("later", "started", "2026-12-20"),
    item("overdue", "unstarted", "2026-11-20"),
    item("week", "backlog", "2026-12-05"),
    item("today", "started", "2026-11-28"),
    item("done", "completed", "2026-11-29"),
    item("undated", "started"),
  ];

  it("keeps open dated work in the range, soonest first, overdue included", () => {
    expect(upcomingDue(items, "7", NOW).map((i) => i.id)).toEqual(["overdue", "today", "week"]);
    expect(upcomingDue(items, "30", NOW).map((i) => i.id)).toEqual(["overdue", "today", "week", "later"]);
    expect(upcomingDue([...items, item("far", "started", "2027-06-01")], "all", NOW).map((i) => i.id)).toEqual([
      "overdue",
      "today",
      "week",
      "later",
      "far",
    ]);
  });

  it("calls a date overdue only once its day has passed", () => {
    expect(isOverdue("2026-11-27", NOW)).toBe(true);
    expect(isOverdue("2026-11-28", NOW)).toBe(false);
    expect(isOverdue(null, NOW)).toBe(false);
  });
});

const entry = (id: string, created_at: string, field = "state", mention = false): TActivityEntry => ({
  id,
  created_at,
  is_mentioned_notification: mention,
  data: { issue_activity: { field } },
});
const at = (day: number, hour = 10) => new Date(2026, 10, day, hour).toISOString();

describe("activity", () => {
  it("merges lists once, newest first, and filters by tab", () => {
    const comment = entry("c", at(28, 9), "comment");
    const mention = entry("m", at(27), "comment", true);
    const change = entry("s", at(28, 11));
    const all = mergeActivity([comment, change], [mention, comment]);
    expect(all.map((e) => e.id)).toEqual(["s", "c", "m"]);
    expect(filterActivity(all, "comments").map((e) => e.id)).toEqual(["c", "m"]);
    expect(filterActivity(all, "mentions").map((e) => e.id)).toEqual(["m"]);
    expect(filterActivity(all, "all")).toHaveLength(3);
  });

  it("groups by day under Shortcut's headings, today first", () => {
    const groups = groupByDay(
      [entry("a", at(28, 11)), entry("b", at(28, 1)), entry("c", at(27)), entry("d", at(3))],
      NOW
    );
    expect(groups.map((g) => [g.label, g.entries.length])).toEqual([
      ["Saturday, Nov 28 — Today", 2],
      ["Friday, Nov 27", 1],
      ["Tuesday, Nov 3", 1],
    ]);
    expect(groupByDay([entry("c", at(27))], NOW).map((g) => [g.label, g.entries.length])).toEqual([
      ["Saturday, Nov 28 — Today", 0],
      ["Friday, Nov 27", 1],
    ]);
    expect(dayLabel(new Date(2025, 11, 31), NOW)).toBe("Wednesday, Dec 31, 2025");
  });
});

describe("open checklist items from the synced copy", () => {
  const call = async (context: Parameters<typeof handleEdgeRequest>[1], method: string, url: string, body?: unknown) =>
    (
      await handleEdgeRequest(
        toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
        context
      )
    )[1] as Record<string, unknown>;

  it("lists unchecked items on work items the person created or is assigned, with their parent", async () => {
    const { context, copy, me } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const base = `/api/workspaces/acme/projects/${String(project.id)}`;
    const work = await call(context, "POST", `${base}/issues/`, { name: "Write the plan" });
    const list = `${base}/issues/${String(work.id)}/checklist-items/`;
    const open = await call(context, "POST", list, { text: "Draft outline" });
    await call(context, "POST", list, { text: "Pick a title", done: true });

    expect(await openChecklistItems(copy, me.id)).toEqual([
      {
        id: String(open.id),
        text: "Draft outline",
        work_item_id: String(work.id),
        project_id: String(project.id),
        item_name: "Write the plan",
        sequence_id: 1,
        project_identifier: "LCH",
      },
    ]);
    // Someone who neither created nor holds the work item does not see its checklist.
    expect(await openChecklistItems(copy, "user-bob")).toEqual([]);
  });
});
