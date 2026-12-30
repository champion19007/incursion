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
    // The archive list shows only items that carry their archive date.
    const [listed] = (await call(context, "GET", `${P}/archived-issues/`)).data.results as { archived_at: unknown }[];
    expect(typeof listed?.archived_at).toBe("string");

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

describe("projects, bulk delete and module links on edge", () => {
  it("archives a project out of the list and restores it", async () => {
    const { context, P } = await setup();
    const projectId = P.split("/").at(-1)!;
    const archived = await call(context, "POST", `${P}/archive/`);
    expect(typeof archived.data.archived_at).toBe("string");
    const project = async () =>
      (
        (await call(context, "GET", `${W}/projects/`)).data as unknown as { id: string; archived_at: string | null }[]
      ).find((p) => p.id === projectId);
    expect((await project())?.archived_at).not.toBeNull();
    expect((await call(context, "DELETE", `${P}/archive/`)).status).toBe(204);
    expect((await project())?.archived_at).toBeNull();
  });

  it("deletes several work items at once, and nothing if one is not in the project", async () => {
    const { context, P, finished, open, names } = await setup();
    expect((await call(context, "DELETE", `${P}/bulk-delete-issues/`, { issue_ids: [finished, "nope"] })).status).toBe(
      404
    );
    expect(new Set(await names("issues"))).toEqual(new Set(["Finished", "Open"]));
    expect((await call(context, "DELETE", `${P}/bulk-delete-issues/`, { issue_ids: [finished, open] })).status).toBe(
      204
    );
    expect(await names("issues")).toEqual([]);
  });

  it("adds, edits and removes module links, keeping only web addresses", async () => {
    const { context, P } = await setup();
    const module = await call(context, "POST", `${P}/modules/`, { name: "Launch" });
    const M = `${P}/modules/${String(module.data.id)}`;
    const made = await call(context, "POST", `${M}/module-links/`, { url: "https://example.com/spec", title: "Spec" });
    expect(made.data).toMatchObject({ url: "https://example.com/spec", title: "Spec" });
    expect((await call(context, "POST", `${M}/module-links/`, { url: "javascript:alert(1)" })).status).toBe(400);
    await call(context, "PATCH", `${M}/module-links/${String(made.data.id)}/`, { title: "The spec" });
    expect((await call(context, "GET", `${M}/`)).data.link_module).toEqual([
      expect.objectContaining({ id: made.data.id, title: "The spec", url: "https://example.com/spec" }),
    ]);
    expect((await call(context, "DELETE", `${M}/module-links/${String(made.data.id)}/`)).status).toBe(204);
    expect((await call(context, "GET", `${M}/`)).data.link_module).toEqual([]);
  });
});

describe("bulk editing work items on edge", () => {
  it("sets single values and adds to lists on every chosen item", async () => {
    const { context, P, finished, open } = await setup();
    const label = async (name: string) =>
      String((await call(context, "POST", `${P}/issue-labels/`, { name, color: "#ff0000" })).data.id);
    const first = await label("First");
    const second = await label("Second");
    await call(context, "PATCH", `${P}/issues/${open}/`, { label_ids: [first] });

    const changed = await call(context, "POST", `${P}/bulk-operation-issues/`, {
      issue_ids: [finished, open],
      properties: { priority: "high", label_ids: [second] },
    });
    expect(changed.status).toBe(201);
    const item = async (id: string) => (await call(context, "GET", `${P}/issues/${id}/`)).data;
    expect(await item(finished)).toMatchObject({ priority: "high", label_ids: [second] });
    // The label already there stays; the chosen one is added.
    expect(new Set((await item(open)).label_ids as string[])).toEqual(new Set([first, second]));
  });

  it("refuses an empty choice, or a work item from elsewhere, before changing anything", async () => {
    const { context, P, open } = await setup();
    const bulk = (body: unknown) => call(context, "POST", `${P}/bulk-operation-issues/`, body);
    expect((await bulk({ issue_ids: [], properties: { priority: "low" } })).status).toBe(400);
    expect((await bulk({ issue_ids: [open], properties: {} })).status).toBe(400);
    expect((await bulk({ issue_ids: [open, "elsewhere"], properties: { priority: "low" } })).status).toBe(404);
    expect((await call(context, "GET", `${P}/issues/${open}/`)).data.priority).not.toBe("low");
  });
});

describe("watch level on edge", () => {
  it("reads and changes my own notifications level for a project", async () => {
    const { context, P } = await setup();
    expect((await call(context, "GET", `${P}/watch/`)).data).toEqual({ watch_level: "involved" });
    expect((await call(context, "PATCH", `${P}/watch/`, { watch_level: "all" })).data).toEqual({ watch_level: "all" });
    expect((await call(context, "GET", `${P}/watch/`)).data).toEqual({ watch_level: "all" });
    expect((await call(context, "PATCH", `${P}/watch/`, { watch_level: "loud" })).status).toBe(400);
  });
});
