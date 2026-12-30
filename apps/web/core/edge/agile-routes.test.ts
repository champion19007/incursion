/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import { refusalText } from "./refusals";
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

  it("leaves out limits and allowed states of a deleted state, which could not be saved again", async () => {
    const { context, base } = await setup();
    const url = `${base}/agile/configuration/`;
    const [backlog] = (await call(context, "GET", url)).data.states as { id: string }[];
    await call(context, "PATCH", url, {
      version: 0,
      wip_limits: { [backlog!.id]: 5, gone: 2, "_unassigned:gone": 1 },
      workflows: { task: [backlog!.id, "gone"], issue: ["gone"] },
    });
    const { data } = await call(context, "GET", url);
    expect(data.wip_limits).toEqual({ [backlog!.id]: 5 });
    expect(data.workflows).toEqual({ task: [backlog!.id] });
  });

  it("shows a stale save in a sentence", async () => {
    const { context, server, base } = await setup();
    server.refuseNext = { status: 409, code: "configuration_changed" };
    const stale = await call(context, "PATCH", `${base}/agile/configuration/`, { version: 0, lanes: [] });
    expect(stale).toEqual({ status: 409, data: { detail: "Configuration changed. Reload it before saving." } });
  });
});

describe("role refusals on the project screens", () => {
  it("undo a refused instant edit, and say why in a sentence", async () => {
    const { context, server, base } = await setup();
    server.refuseNext = { status: 403, code: "role_forbids_create_work" };
    // Not refused as a request error any more (the fake server's instant undo can beat the reply).
    expect((await call(context, "POST", `${base}/issues/`, { name: "Not allowed" })).status).not.toBe(403);
    const names = async () =>
      ((await call(context, "GET", `${base}/issues/`)).data.results as { name: string }[]).map((item) => item.name);
    await vi.waitFor(async () => expect(await names()).not.toContain("Not allowed"));
    // live-refresh shows this sentence in its "A change was not saved" toast.
    expect(refusalText("role_forbids_create_work")).toBe("Your project role does not permit create work.");
  });
});
