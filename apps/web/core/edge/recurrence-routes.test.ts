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

describe("recurring work items routes on edge", () => {
  it("parses 'every Monday: standup notes', lists, pauses, and deletes cleanly", async () => {
    const { context } = await createTestEdge();
    const proj = await call(context, "POST", "/api/workspaces/acme/projects/", { name: "Core", identifier: "COR" });
    const pid = String(proj.data.id);
    const base = `/api/workspaces/acme/projects/${pid}/recurring-items`;

    const created = await call(context, "POST", base, { phrase: "every Monday: standup notes", priority: "low" });
    expect(created.data).toMatchObject({
      name: "standup notes",
      frequency: "weekly",
      day_of_week: 1,
      priority: "low",
      enabled: true,
    });
    const ruleId = String(created.data.id);

    const listed = await call(context, "GET", base);
    expect((listed.data.items as unknown[]).length).toBe(1);

    const paused = await call(context, "PATCH", `${base}/${ruleId}`, { enabled: false });
    expect(paused.data.enabled).toBe(false);

    expect((await call(context, "DELETE", `${base}/${ruleId}`)).status).toBe(204);
    expect((await call(context, "GET", base)).data.items).toEqual([]);
  });
});
