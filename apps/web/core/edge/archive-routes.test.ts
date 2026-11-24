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

const W = "/api/workspaces/acme";

/** A project with one finished and one open work item. */
const setup = async () => {
  const { context } = await createTestEdge();
  const project = await call(context, "POST", `${W}/projects/`, { name: "Launch", identifier: "LCH" });
  const P = `${W}/projects/${String(project.data.id)}`;
  const state = async (name: string, group: string) =>
    String((await call(context, "POST", `${P}/states/`, { name, group, color: "#888888", description: "" })).data.id);
  const done = await state("Done", "completed");
  const todo = await state("Todo", "unstarted");
  const finished = await call(context, "POST", `${P}/issues/`, { name: "Finished", state_id: done });
  const open = await call(context, "POST", `${P}/issues/`, { name: "Open", state_id: todo });
  const names = async (path: string) =>
    ((await call(context, "GET", `${P}/${path}/`)).data.results as { name: string }[]).map((item) => item.name);
  return { context, P, finished: String(finished.data.id), open: String(open.data.id), names };
};

describe("archiving work items on edge", () => {
  it("archives finished work, shows it among archived items, and restores it", async () => {
    const { context, P, finished, names } = await setup();
    const archived = await call(context, "POST", `${P}/issues/${finished}/archive/`);
    expect(archived.status).toBe(201);
    expect(typeof archived.data.archived_at).toBe("string");
    expect(await names("archived-issues")).toEqual(["Finished"]);
    expect(await names("issues")).toEqual(["Open"]);
    // Its own page still opens.
    expect((await call(context, "GET", `${P}/issues/${finished}/archive/`)).data).toMatchObject({ name: "Finished" });

    expect((await call(context, "DELETE", `${P}/issues/${finished}/archive/`)).status).toBe(204);
    expect(await names("archived-issues")).toEqual([]);
    expect(new Set(await names("issues"))).toEqual(new Set(["Finished", "Open"]));
  });

  it("refuses to archive work that is not done or cancelled, alone or in bulk", async () => {
    const { context, P, finished, open, names } = await setup();
    const refused = await call(context, "POST", `${P}/issues/${open}/archive/`);
    expect(refused).toMatchObject({
      status: 400,
      data: { error: expect.stringContaining("completed or cancelled") as unknown },
    });
    // In bulk, one open item stops the whole batch, so nothing is half done.
    expect((await call(context, "POST", `${P}/bulk-archive-issues/`, { issue_ids: [finished, open] })).status).toBe(
      400
    );
    expect(await names("archived-issues")).toEqual([]);
    expect((await call(context, "POST", `${P}/bulk-archive-issues/`, { issue_ids: [finished] })).status).toBe(201);
    expect(await names("archived-issues")).toEqual(["Finished"]);
    expect((await call(context, "POST", `${P}/bulk-archive-issues/`, { issue_ids: [] })).status).toBe(400);
    expect((await call(context, "POST", `${P}/issues/missing/archive/`)).status).toBe(404);
  });
});

describe("timeline dates on edge", () => {
  it("moves dates for several items at once and leaves untouched dates alone", async () => {
    const { context, P, finished, open } = await setup();
    await call(context, "PATCH", `${P}/issues/${open}/`, { start_date: "2026-03-01", target_date: "2026-03-05" });
    const moved = await call(context, "POST", `${P}/issue-dates/`, {
      updates: [
        { id: open, target_date: "2026-03-10" },
        { id: finished, start_date: "2026-04-01", target_date: "2026-04-02" },
      ],
    });
    expect(moved.status).toBe(201);
    expect((await call(context, "GET", `${P}/issues/${open}/`)).data).toMatchObject({
      start_date: "2026-03-01",
      target_date: "2026-03-10",
    });
    expect((await call(context, "GET", `${P}/issues/${finished}/`)).data).toMatchObject({ start_date: "2026-04-01" });
    expect(
      (await call(context, "POST", `${P}/issue-dates/`, { updates: [{ id: "nope", start_date: "2026-01-01" }] })).status
    ).toBe(404);
    expect((await call(context, "POST", `${P}/issue-dates/`, {})).status).toBe(400);
  });
});
