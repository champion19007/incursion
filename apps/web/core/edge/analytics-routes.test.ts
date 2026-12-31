/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import { rangeOf } from "./analytics-routes";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> & Record<string, unknown>[] };
};

const W = "/api/workspaces/acme";

const setup = async () => {
  const edge = await createTestEdge();
  const project = await call(edge.context, "POST", `${W}/projects/`, { name: "Launch", identifier: "LCH" });
  const base = `${W}/projects/${String(project.data.id)}`;
  const done = await call(edge.context, "POST", `${base}/states/`, { name: "Done", group: "completed", color: "#0a0" });
  const item = async (name: string, priority: string) =>
    String((await call(edge.context, "POST", `${base}/issues/`, { name, priority })).data.id);
  const a = await item("A", "high");
  await item("B", "high");
  await item("C", "low");
  await call(edge.context, "PATCH", `${base}/issues/${a}/`, { state_id: String(done.data.id) });
  return { ...edge, projectId: String(project.data.id) };
};

describe("analytics on edge", () => {
  it("answers the overview and work-item tabs, and the per-project stats", async () => {
    const { context, projectId } = await setup();
    const overview = await call(context, "GET", `${W}/advance-analytics/?tab=overview`);
    expect(overview.status).toBe(200);
    expect(overview.data).toMatchObject({ total_projects: { count: 1 }, total_work_items: { count: 3 } });

    const items = await call(context, "GET", `${W}/advance-analytics/?tab=work-items`);
    expect(items.data).toMatchObject({ total_work_items: { count: 3 }, completed_work_items: { count: 1 } });

    const stats = await call(context, "GET", `${W}/advance-analytics-stats/?type=work-items`);
    expect(stats.data).toEqual([
      expect.objectContaining({ project_id: projectId, project__name: "Launch", completed_work_items: 1 }),
    ]);
  });

  it("counts per person inside a project, then the work nobody has", async () => {
    const { context, projectId, me } = await setup();
    const base = `${W}/projects/${projectId}`;
    await call(context, "POST", `${base}/issues/`, { name: "D", assignee_ids: [me.id] });
    const stats = await call(context, "GET", `${base}/advance-analytics-stats/?type=work-items`);
    expect(stats.data).toHaveLength(2);
    expect(stats.data[0]).toMatchObject({ assignee_id: me.id, display_name: expect.any(String) });
    expect(stats.data[1]).toMatchObject({ completed_work_items: 1 });
    expect(stats.data[1]).not.toHaveProperty("display_name");
  });

  it("draws the project totals and custom charts, grouped or not", async () => {
    const { context } = await setup();
    const totals = await call(context, "GET", `${W}/advance-analytics-charts/?type=projects`);
    expect(totals.data).toContainEqual({ key: "work_items", name: "Work Items", count: 3 });

    const byPriority = await call(
      context,
      "GET",
      `${W}/advance-analytics-charts/?type=custom-work-items&x_axis=PRIORITY`
    );
    expect(byPriority.data).toEqual({
      data: [
        { key: "high", name: "high", count: 2 },
        { key: "low", name: "low", count: 1 },
      ],
      schema: {},
    });

    const grouped = await call(
      context,
      "GET",
      `${W}/advance-analytics-charts/?type=custom-work-items&x_axis=PRIORITY&group_by=STATE_GROUPS`
    );
    const data = (grouped.data as unknown as { data: Record<string, unknown>[] }).data;
    expect(data.find((row) => row.key === "high")).toMatchObject({ count: 2, completed: 1, backlog: 1 });
    expect((grouped.data as unknown as { schema: object }).schema).toMatchObject({
      completed: "completed",
      backlog: "backlog",
    });

    const monthly = await call(context, "GET", `${W}/advance-analytics-charts/?type=work-items`);
    const months = (monthly.data as unknown as { data: { created_issues: number; completed_issues: number }[] }).data;
    expect(months.at(-1)).toMatchObject({ created_issues: 3, completed_issues: 1 });

    expect(
      (await call(context, "GET", `${W}/advance-analytics-charts/?type=custom-work-items&x_axis=NOPE`)).status
    ).toBe(400);
  });

  it("is for admins and members only", async () => {
    const { context, workspace } = await setup();
    workspace.role = 5;
    expect((await call(context, "GET", `${W}/advance-analytics/?tab=overview`)).status).toBe(403);
  });

  it("reads the date filters as day ranges", () => {
    const now = new Date("2026-03-10T15:00:00Z");
    const midnight = Date.UTC(2026, 2, 10) / 1000;
    expect(rangeOf("yesterday", now)).toEqual({ from: midnight - 86_400, to: midnight - 1 });
    expect(rangeOf("last_7_days", now)).toEqual({ from: midnight - 7 * 86_400, to: midnight + 86_399 });
    expect(rangeOf(undefined, now)).toBeNull();
  });
});
