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
  return { status, data: data as Record<string, unknown> & unknown[] };
};

describe("saved views on edge", () => {
  it("saves a view with its filters and lists only the work items it matches", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    expect(project.data.issue_views_view).toBe(true);
    const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
    await call(context, "POST", `${base}/issues/`, { name: "Urgent one", priority: "urgent" });
    await call(context, "POST", `${base}/issues/`, { name: "Calm one", priority: "low" });

    const view = await call(context, "POST", `${base}/views/`, {
      name: "Urgent",
      access: 0,
      rich_filters: { priority__in: "urgent" },
      display_filters: { layout: "list" },
      logo_props: { in_use: "emoji" },
      query: {},
    });
    expect(view.status).toBe(201);
    expect(view.data).toMatchObject({
      name: "Urgent",
      access: 0,
      rich_filters: { priority__in: "urgent" },
      owned_by: "user-alice",
    });
    const viewId = String(view.data.id);

    const issues = await call(context, "GET", `${base}/views/${viewId}/issues/`);
    expect((issues.data.results as unknown as { name: string }[]).map((i) => i.name)).toEqual(["Urgent one"]);

    await call(context, "PATCH", `${base}/views/${viewId}/`, { name: "Urgent work" });
    expect((await call(context, "GET", `${base}/views/`)).data).toEqual([
      expect.objectContaining({ name: "Urgent work" }),
    ]);
    await call(context, "DELETE", `${base}/views/${viewId}/`);
    expect((await call(context, "GET", `${base}/views/`)).data).toEqual([]);
  });
});
