/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import { roleRefusal, type TEdgeContext } from "./router";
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
  await call(edge.context, "POST", `${base}/issues/`, { name: "Write the plan" });
  return { ...edge, base };
};

describe("agile configuration on edge", () => {
  it("starts empty, with the project's states, counts and members", async () => {
    const { context, base } = await setup();
    const config = await call(context, "GET", `${base}/agile/configuration/`);
    expect(config.data).toMatchObject({
      version: 0,
      lanes: [],
      roles: [],
      wip_limits: {},
      workflows: {},
      can_configure: true,
      members: [{ id: "user-alice", name: "Alice", role: 20 }],
      states: [expect.objectContaining({ name: "Backlog", group: "backlog", count: 1 })],
    });
  });

  it("saves against the version it was loaded at", async () => {
    const { context, base } = await setup();
    const saved = await call(context, "PATCH", `${base}/agile/configuration/`, {
      version: 0,
      lanes: [{ id: "ops", name: "Operations" }],
      estimation_roles: [{ id: "dev", name: "Development" }],
      custom_fields: [],
      wip_limits: {},
      roles: [{ id: "reviewer", name: "Reviewer", permissions: ["view_work", "comment"], members: [] }],
    });
    expect(saved.data).toMatchObject({
      version: 1,
      lanes: [{ id: "ops", name: "Operations" }],
      roles: [{ id: "reviewer", permissions: ["view_work", "comment"] }],
    });
    const again = await call(context, "PATCH", `${base}/agile/configuration/`, { version: 1, lanes: [] });
    expect(again.data.version).toBe(2);
  });

  it("shows a stale save and a role's refusal in Django's words", async () => {
    const { context, server, base } = await setup();
    server.refuseNext = { status: 409, code: "configuration_changed" };
    const stale = await call(context, "PATCH", `${base}/agile/configuration/`, { version: 0, lanes: [] });
    expect(stale).toEqual({ status: 409, data: { detail: "Configuration changed. Reload it before saving." } });
    expect(roleRefusal("role_forbids_plan_sprints")).toBe("Your project role does not permit plan sprints.");
    expect(roleRefusal("member_required")).toBeUndefined();
  });
});

describe("role refusals on Plane's own screens", () => {
  it("put Django's sentence where Plane's toasts read it", async () => {
    const { context, server, base } = await setup();
    server.refuseNext = { status: 403, code: "role_forbids_create_work" };
    const refused = await call(context, "POST", `${base}/issues/`, { name: "Not allowed" });
    expect(refused).toEqual({
      status: 403,
      data: {
        error: "Your project role does not permit create work.",
        code: "role_forbids_create_work",
        detail: "Your project role does not permit create work.",
      },
    });
  });
});
