/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import { toTenths } from "./agile-report-routes";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> };
};

const setup = async () => {
  const edge = await createTestEdge();
  const project = await call(edge.context, "POST", "/api/workspaces/acme/projects/", {
    name: "Launch",
    identifier: "LCH",
  });
  const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
  return { ...edge, base, agile: `${base}/agile` };
};

describe("agile reports on edge", () => {
  it("rounds the forecast to tenths as Python's Decimal does", () => {
    expect(toTenths(2.25)).toBe("2.2");
    expect(toTenths(2.35)).toBe("2.4");
    expect(toTenths(3)).toBe("3.0");
    expect(toTenths(1 / 3)).toBe("0.3");
  });

  it("reports current totals and sprint velocity, and records a snapshot", async () => {
    const { context, base, agile } = await setup();
    const created = await call(context, "POST", `${agile}/backlog/`, {
      names: ["Book the venue", "Print badges"],
      kind: "story",
    });
    const [first] = created.data as unknown as { id: string }[];
    await call(context, "PATCH", `${agile}/items/${first!.id}/`, { version: 1, role_points: { dev: "3" } });
    const cycle = await call(context, "POST", `${base}/cycles/`, { name: "Sprint 1" });
    await call(context, "POST", `${agile}/assign/`, {
      issue_ids: [first!.id],
      cycle_id: cycle.data.id,
      include_children: true,
    });

    const report = await call(context, "GET", `${agile}/reports/?cycle=project`);
    expect(report.data).toMatchObject({
      current: { total: 2, completed: 0, points: "3", completed_points: "0" },
      snapshots: [],
      velocity: [{ name: "Sprint 1", total: 1, points: "3" }],
      average_velocity: null,
      forecast_sprints: null,
      recorded_from: null,
    });
    const sprint = await call(context, "GET", `${agile}/reports/?cycle=${String(cycle.data.id)}`);
    expect(sprint.data.current).toMatchObject({ total: 1 });

    // Newest first, whatever order they were made in; undated ones are still ahead.
    for (const [name, start_date, end_date] of [
      ["Sprint 3", "2026-02-15", "2026-02-28"],
      ["Sprint 2", "2026-02-01", "2026-02-14"],
    ])
      // oxlint-disable-next-line no-await-in-loop -- the order they are made in is the point
      await call(context, "POST", `${base}/cycles/`, { name, start_date, end_date });
    const ordered = await call(context, "GET", `${agile}/reports/?cycle=project`);
    expect((ordered.data.velocity as { name: string }[]).map((entry) => entry.name)).toEqual([
      "Sprint 1",
      "Sprint 3",
      "Sprint 2",
    ]);

    const recorded = await call(context, "POST", `${agile}/reports/`, {});
    const today = new Date().toISOString().slice(0, 10);
    expect(recorded.data).toMatchObject({ recorded_from: today, snapshots: [{ day: today }] });
  });

  it("lists the agile history as the project timeline, one entry per changed field", async () => {
    const { context, server, base, agile } = await setup();
    const created = await call(context, "POST", `${agile}/backlog/`, { names: ["Book the venue"], kind: "story" });
    const [item] = created.data as unknown as { id: string }[];
    expect((await call(context, "GET", `${agile}/timeline/`)).data).toMatchObject({ count: 0, results: [] });
    const projectId = base.split("/").pop()!;
    server.pushServerOp(
      {
        type: "create",
        entity: "agile_change",
        entityId: "change-0001",
        fields: {
          project_id: projectId,
          work_item_id: item!.id,
          version: 2,
          changes: JSON.stringify({
            severity: { before: "normal", after: "critical" },
            role_points: { before: {}, after: { dev: "3" } },
          }),
          created_by: "user-alice",
          created_at: 1_700_000_000,
          updated_at: 1_700_000_000,
        },
      },
      projectId
    );
    let timeline = (await call(context, "GET", `${agile}/timeline/`)).data;
    for (let tries = 0; timeline.count === 0 && tries < 50; tries++) {
      // oxlint-disable-next-line no-await-in-loop -- waits for the pushed operation to apply
      await new Promise((resolve) => setTimeout(resolve, 10));
      // oxlint-disable-next-line no-await-in-loop -- see above
      timeline = (await call(context, "GET", `${agile}/timeline/`)).data;
    }
    expect(timeline).toMatchObject({
      count: 2,
      results: [
        {
          verb: "updated",
          field: "severity",
          old_value: "normal",
          new_value: "critical",
          actor: "Alice",
          identifier: "LCH-1",
        },
        { field: "role_points", old_value: "{}", new_value: '{"dev":"3"}' },
      ],
    });
    expect((await call(context, "GET", `${agile}/reports/?cycle=nope`)).status).toBe(404);
  });
});
