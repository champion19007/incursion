/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import { cycleStatus } from "./mappers";
import { localToday } from "./planning-tools";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> & unknown[] };
};

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const setup = async () => {
  const edge = await createTestEdge();
  const P = "/api/workspaces/acme/projects";
  const project = await call(edge.context, "POST", `${P}/`, { name: "Launch", identifier: "LCH" });
  const base = `${P}/${String(project.data.id)}`;
  const item = async (name: string) => String((await call(edge.context, "POST", `${base}/issues/`, { name })).data.id);
  return { ...edge, base, item };
};

describe("burn-down on edge", () => {
  it("charts what is still pending each day, with nothing for days to come", async () => {
    const { context, base, item } = await setup();
    const cycle = await call(context, "POST", `${base}/cycles/`, {
      name: "Sprint",
      start_date: day(-2),
      end_date: day(2),
      logo_props: {},
    });
    const cycleId = String(cycle.data.id);
    const [a, b] = [await item("A"), await item("B")];
    await call(context, "POST", `${base}/cycles/${cycleId}/cycle-issues/`, { issues: [a, b] });
    const done = await call(context, "POST", `${base}/states/`, { name: "Done", group: "completed", color: "#0a0" });
    await call(context, "PATCH", `${base}/issues/${a}/`, { state_id: String(done.data.id) });

    const analytics = await call(context, "GET", `${base}/cycles/${cycleId}/analytics/?type=issues`);
    expect(analytics.data.completion_chart).toEqual({
      [day(-2)]: 2,
      [day(-1)]: 2,
      [day(0)]: 1,
      [day(1)]: null,
      [day(2)]: null,
    });
    expect(analytics.data.assignees).toEqual([
      expect.objectContaining({ assignee_id: null, total_issues: 2, completed_issues: 1, pending_issues: 1 }),
    ]);
    const points = await call(context, "GET", `${base}/cycles/${cycleId}/analytics/?type=points`);
    expect(points.data.labels).toEqual([expect.objectContaining({ label_id: null, total_estimates: 0 })]);

    const detail = (await call(context, "GET", `${base}/cycles/${cycleId}/`)).data;
    expect((detail.distribution as { completion_chart: object }).completion_chart).toEqual(
      analytics.data.completion_chart
    );
  });
});

describe("cycles on edge", () => {
  it("creates a cycle and reports its status and progress", async () => {
    const { context, base, item } = await setup();
    const cycle = await call(context, "POST", `${base}/cycles/`, {
      name: "Sprint 1",
      start_date: `${day(-1)}T00:00:00Z`,
      end_date: day(7),
      logo_props: {},
    });
    expect(cycle.status).toBe(201);
    expect(cycle.data).toMatchObject({ name: "Sprint 1", status: "current", start_date: day(-1), total_issues: 0 });
    const cycleId = String(cycle.data.id);

    const a = await item("A");
    const b = await item("B");
    expect((await call(context, "POST", `${base}/cycles/${cycleId}/cycle-issues/`, { issues: [a, b] })).status).toBe(
      201
    );
    await call(context, "PATCH", `${base}/issues/${a}/`, { assignee_ids: ["user-alice"] });
    const list = await call(context, "GET", `${base}/cycles/${cycleId}/cycle-issues/?per_page=50`);
    expect(list.data.total_count).toBe(2);
    expect((await call(context, "GET", `${base}/cycles/${cycleId}/`)).data).toMatchObject({
      total_issues: 2,
      backlog_issues: 2,
      assignee_ids: ["user-alice"],
    });
    expect((await call(context, "GET", `${base}/cycles/`)).data[0]).toMatchObject({ assignee_ids: ["user-alice"] });

    await call(context, "DELETE", `${base}/cycles/${cycleId}/cycle-issues/${a}/`);
    expect((await call(context, "GET", `${base}/cycles/${cycleId}/progress/`)).data).toMatchObject({ total_issues: 1 });
  });

  it("calculates estimate point totals for cycles and modules", async () => {
    const { context, base, item } = await setup();
    const made = await call(context, "POST", `${base}/estimates/`, {
      estimate: { name: "Points", type: "points" },
      estimate_points: [
        { key: 1, value: "1" },
        { key: 2, value: "2" },
        { key: 3, value: "3" },
      ],
    });
    const estimate = made.data as unknown as { id: string; points: { id: string; value: string }[] };
    await call(context, "PATCH", `${base}/`, { estimate: estimate.id });

    const completedState = (
      await call(context, "POST", `${base}/states/`, {
        name: "Done",
        color: "#00ff00",
        group: "completed",
      })
    ).data as unknown as { id: string };

    const a = await item("A");
    await call(context, "PATCH", `${base}/issues/${a}/`, { estimate_point: estimate.points[1]!.id });

    const b = await item("B");
    await call(context, "PATCH", `${base}/issues/${b}/`, {
      estimate_point: estimate.points[2]!.id,
      state_id: completedState.id,
    });

    const cycle = await call(context, "POST", `${base}/cycles/`, { name: "Sprint with estimates" });
    const cycleId = String(cycle.data.id);
    await call(context, "POST", `${base}/cycles/${cycleId}/cycle-issues/`, { issues: [a, b] });

    const cycleData = (await call(context, "GET", `${base}/cycles/${cycleId}/`)).data;
    expect(cycleData).toMatchObject({
      total_issues: 2,
      total_estimate_points: 5,
      completed_estimate_points: 3,
      backlog_estimate_points: 2,
    });

    const progressData = (await call(context, "GET", `${base}/cycles/${cycleId}/progress/`)).data;
    expect(progressData).toMatchObject({
      total_issues: 2,
      total_estimate_points: 5,
      completed_estimate_points: 3,
      backlog_estimate_points: 2,
    });

    const moduleRes = await call(context, "POST", `${base}/modules/`, { name: "Module with estimates" });
    const moduleId = String(moduleRes.data.id);
    await call(context, "POST", `${base}/modules/${moduleId}/issues/`, { issues: [a, b] });

    const moduleData = (await call(context, "GET", `${base}/modules/${moduleId}/`)).data;
    expect(moduleData).toMatchObject({
      total_issues: 2,
      total_estimate_points: 5,
      completed_estimate_points: 3,
      backlog_estimate_points: 2,
    });
  });

  it("transfers unfinished work items to another cycle", async () => {
    const { context, base, item } = await setup();
    const from = String((await call(context, "POST", `${base}/cycles/`, { name: "One" })).data.id);
    const to = String((await call(context, "POST", `${base}/cycles/`, { name: "Two" })).data.id);
    const a = await item("A");
    await call(context, "POST", `${base}/cycles/${from}/cycle-issues/`, { issues: [a] });
    await call(context, "POST", `${base}/cycles/${from}/transfer-issues/`, { new_cycle_id: to });
    expect((await call(context, "GET", `${base}/issues/${a}/`)).data.cycle_id).toBe(to);
  });

  it("archives and lists archived cycles", async () => {
    const { context, base } = await setup();
    const id = String((await call(context, "POST", `${base}/cycles/`, { name: "Old" })).data.id);
    await call(context, "POST", `${base}/cycles/${id}/archive/`);
    expect(await call(context, "GET", `${base}/cycles/`)).toMatchObject({ data: [] });
    expect((await call(context, "GET", `${base}/archived-cycles/`)).data).toHaveLength(1);
    await call(context, "DELETE", `${base}/cycles/${id}/archive/`);
    expect((await call(context, "GET", `${base}/cycles/`)).data).toHaveLength(1);
  });

  it("checks the order of the dates", async () => {
    const { context, base } = await setup();
    expect(
      (await call(context, "POST", `${base}/cycles/date-check/`, { start_date: day(5), end_date: day(1) })).data
    ).toEqual({ status: false });
    expect(
      (await call(context, "POST", `${base}/cycles/date-check/`, { start_date: day(1), end_date: day(5) })).data
    ).toEqual({ status: true });
  });

  it("names the cycle status from its dates", () => {
    expect(cycleStatus(null, null, "2026-11-05")).toBe("draft");
    expect(cycleStatus("2026-11-01", "2026-11-04", "2026-11-05")).toBe("completed");
    expect(cycleStatus("2026-11-06", "2026-11-10", "2026-11-05")).toBe("upcoming");
    expect(cycleStatus("2026-11-05", "2026-11-05", "2026-11-05")).toBe("current");
  });
});

describe("modules on edge", () => {
  it("adds work items to modules from either side and counts them", async () => {
    const { context, base, item } = await setup();
    const m1 = String(
      (await call(context, "POST", `${base}/modules/`, { name: "Payments", status: "planned", member_ids: [] })).data.id
    );
    const m2 = String((await call(context, "POST", `${base}/modules/`, { name: "Search" })).data.id);
    const a = await item("A");
    const b = await item("B");
    await call(context, "POST", `${base}/modules/${m1}/issues/`, { issues: [a, b] });
    await call(context, "POST", `${base}/issues/${a}/modules/`, { modules: [m2], removed_modules: [m1] });
    expect((await call(context, "GET", `${base}/issues/${a}/`)).data.module_ids).toEqual([m2]);
    expect((await call(context, "GET", `${base}/modules/${m1}/`)).data).toMatchObject({
      status: "planned",
      total_issues: 1,
    });
    const list = await call(context, "GET", `${base}/modules/${m2}/issues/?group_by=issue_module__module_id`);
    expect(Object.keys(list.data.results as object)).toEqual([m2]);
    await call(context, "DELETE", `${base}/modules/${m1}/issues/${b}/`);
    expect((await call(context, "GET", `${base}/modules/${m1}/`)).data.total_issues).toBe(0);
  });

  it("deleting a module takes it off its work items", async () => {
    const { context, base, item } = await setup();
    const m = String((await call(context, "POST", `${base}/modules/`, { name: "Gone" })).data.id);
    const a = await item("A");
    await call(context, "POST", `${base}/modules/${m}/issues/`, { issues: [a] });
    await call(context, "DELETE", `${base}/modules/${m}/`);
    expect((await call(context, "GET", `${base}/issues/${a}/`)).data.module_ids).toEqual([]);
  });

  it("filters the project list by cycle and module", async () => {
    const { context, base, item } = await setup();
    const c = String((await call(context, "POST", `${base}/cycles/`, { name: "C" })).data.id);
    const a = await item("A");
    await item("B");
    await call(context, "POST", `${base}/cycles/${c}/cycle-issues/`, { issues: [a] });
    const filters = encodeURIComponent(JSON.stringify({ cycle_id__in: c }));
    expect((await call(context, "GET", `${base}/issues/?filters=${filters}`)).data.total_count).toBe(1);
  });
});

describe("today's date", () => {
  it("is the date in the person's time zone", () => {
    const lateUtc = new Date("2026-11-06T23:30:00Z");
    expect(localToday("UTC", lateUtc)).toBe("2026-11-06");
    expect(localToday("Pacific/Auckland", lateUtc)).toBe("2026-11-07");
  });
});
