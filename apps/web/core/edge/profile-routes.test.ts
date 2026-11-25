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

describe("Your work on edge", () => {
  it("counts what the person created, is assigned and has finished, overall and per project", async () => {
    const { context, me } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
    const done = await call(context, "POST", `${base}/states/`, { name: "Done", group: "completed", color: "#0a0" });
    const first = await call(context, "POST", `${base}/issues/`, {
      name: "Mine",
      assignee_ids: [me.id],
      priority: "high",
    });
    await call(context, "POST", `${base}/issues/`, {
      name: "Finished",
      assignee_ids: [me.id],
      priority: "high",
      state_id: String(done.data.id),
    });
    await call(context, "POST", `${base}/issues/`, { name: "Unassigned" });

    const stats = await call(context, "GET", `/api/workspaces/acme/user-stats/${me.id}/`);
    expect(stats.status).toBe(200);
    expect(stats.data).toMatchObject({
      created_issues: 3,
      assigned_issues: 2,
      completed_issues: 1,
      pending_issues: 1,
      priority_distribution: [{ priority: "high", priority_count: 2 }],
    });
    expect(stats.data.state_distribution).toEqual(
      expect.arrayContaining([{ state_group: "completed", state_count: 1 }])
    );

    const profile = await call(context, "GET", `/api/workspaces/acme/user-profile/${me.id}/`);
    expect(profile.data.project_data).toEqual([
      { id: String(project.data.id), created_issues: 3, assigned_issues: 2, completed_issues: 1, pending_issues: 1 },
    ]);
    expect(profile.data.user_data).toMatchObject({ display_name: "Alice" });

    // The Assigned, Created and Subscribed tabs.
    const list = async (query: string) =>
      (await call(context, "GET", `/api/workspaces/acme/user-issues/${me.id}/?${query}&per_page=50`)).data;
    expect((await list(`assignees=${me.id}`)).total_count).toBe(2);
    expect((await list(`created_by=${me.id}`)).total_count).toBe(3);
    expect((await list(`subscriber=${me.id}`)).results).toEqual([]);
    // The Voted tab: work items the person voted for.
    expect((await list(`voter=${me.id}`)).total_count).toBe(0);
    await call(context, "POST", `${base}/agile/items/${String(first.data.id)}/vote/`);
    expect((await list(`voter=${me.id}`)).total_count).toBe(1);

    const activity = await call(context, "GET", `/api/workspaces/acme/user-activity/${me.id}/?per_page=50`);
    expect(activity.status).toBe(200);
    expect(activity.data).toMatchObject({ prev_page_results: false, results: expect.any(Array) as unknown });
  });

  it("lists the home widgets this build has, so Manage widgets is never empty", async () => {
    const { context } = await createTestEdge();
    const widgets = await call(context, "GET", "/api/workspaces/acme/home-preferences/");
    expect(widgets.data).toEqual([
      { key: "quick_links", name: "Quick links", is_enabled: true, sort_order: 2000 },
      { key: "recents", name: "Recents", is_enabled: true, sort_order: 1000 },
      { key: "my_stickies", name: "Your stickies", is_enabled: true, sort_order: 500 },
    ]);
    const toggled = await call(context, "PATCH", "/api/workspaces/acme/home-preferences/recents/", {
      is_enabled: false,
    });
    expect(toggled.data).toMatchObject({ key: "recents", is_enabled: false });
  });
});

describe("screens found stuck in user testing", () => {
  it("answers project counts, old-style item links, drafts and stickies", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const projectId = String(project.data.id);
    const item = await call(context, "POST", `/api/workspaces/acme/projects/${projectId}/issues/`, { name: "One" });

    const stats = await call(context, "GET", `/api/workspaces/acme/project-stats/?project_ids=${projectId}`);
    expect(stats.data).toEqual([
      { id: projectId, total_issues: 1, completed_issues: 0, total_cycles: 0, total_modules: 0, total_members: 1 },
    ]);

    const meta = await call(
      context,
      "GET",
      `/api/workspaces/acme/projects/${projectId}/issues/${String(item.data.id)}/meta/`
    );
    expect(meta.data).toEqual({ project_identifier: "LCH", sequence_id: "1" });

    expect((await call(context, "GET", "/api/workspaces/acme/draft-issues/")).data).toMatchObject({ results: [] });
    expect((await call(context, "GET", "/api/workspaces/acme/stickies/")).data).toMatchObject({ results: [] });
  });
});
