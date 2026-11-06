/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> };
};

describe("portfolio on edge", () => {
  it("adds up work, goals, open risks and time per project", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
    const late = await call(context, "POST", `${base}/issues/`, {
      name: "Late",
      target_date: "2020-01-01",
      assignee_ids: ["user-alice"],
    });
    await call(context, "POST", `${base}/issues/`, { name: "Fine", assignee_ids: ["user-alice"] });
    await call(context, "POST", `${base}/goals/`, { title: "Grow", status: "achieved" });
    await call(context, "POST", `${base}/goals/`, { title: "Old", status: "archived" });
    const risks = await call(context, "POST", `${base}/boards/`, { name: "Risks", template_id: "risk" });
    const cards = `${base}/boards/${String(risks.data.id)}/cards/`;
    await call(context, "POST", cards, { title: "Venue falls through", properties: { status: "Identified" } });
    await call(context, "POST", cards, { title: "Old risk", properties: { status: "Closed" } });
    await call(context, "POST", `${base}/time-entries/`, {
      issue_id: late.data.id,
      spent_on: "2026-01-05",
      duration_minutes: 30,
    });

    const projects = await call(context, "GET", "/api/workspaces/acme/portfolio/?view=projects&time_zone=UTC");
    expect(projects.data).toMatchObject({
      count: 1,
      view: "projects",
      results: [
        {
          identifier: "LCH",
          work_items: 2,
          completed_items: 0,
          overdue_items: 1,
          goal_count: 1,
          achieved_goals: 1,
          open_risks: 1,
          time_minutes: 30,
          time_scope: "project",
        },
      ],
    });
    const workload = await call(context, "GET", "/api/workspaces/acme/portfolio/?view=workload");
    expect(workload.data.results).toEqual([
      { member_id: "user-alice", member_name: "Alice", open_items: 2, overdue_items: 1, project_count: 1 },
    ]);
    const none = await call(context, "GET", "/api/workspaces/acme/portfolio/?search=zzz");
    expect(none.data).toMatchObject({ count: 0, results: [] });
  });
});
