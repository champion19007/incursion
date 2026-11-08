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

type TItem = { id: string; name: string; kind: string; version: number; [key: string]: unknown };

const setup = async () => {
  const edge = await createTestEdge();
  const project = await call(edge.context, "POST", "/api/workspaces/acme/projects/", {
    name: "Launch",
    identifier: "LCH",
  });
  const projectId = String(project.data.id);
  const base = `/api/workspaces/acme/projects/${projectId}`;
  const created = await call(edge.context, "POST", `${base}/agile/backlog/`, {
    names: ["Book the venue", "Print badges", "Invite speakers"],
    kind: "story",
  });
  return { ...edge, base, agile: `${base}/agile`, items: created.data as unknown as TItem[] };
};

const names = (data: unknown) => (data as { results: TItem[] }).results.map((item) => item.name);

describe("agile work items on edge", () => {
  it("creates stories in bulk and lists them in backlog order", async () => {
    const { context, agile, items } = await setup();
    expect(items.map((item) => [item.name, item.kind])).toEqual([
      ["Book the venue", "story"],
      ["Print badges", "story"],
      ["Invite speakers", "story"],
    ]);
    expect(items[0]).toMatchObject({ identifier: "LCH-1", severity: "normal", cycles: [], epic_ids: [] });
    const backlog = await call(context, "GET", `${agile}/backlog/?order=backlog`);
    expect(backlog.data).toMatchObject({ count: 3, next_page: null });
    expect(names(backlog.data)).toEqual(["Book the venue", "Print badges", "Invite speakers"]);
  });

  it("adds tasks only under a top-level item", async () => {
    const { context, agile, items } = await setup();
    const tasks = await call(context, "POST", `${agile}/backlog/`, {
      names: ["Call caterer"],
      kind: "task",
      parent_id: items[0]!.id,
    });
    expect(tasks.data[0]).toMatchObject({ kind: "task", parent_id: items[0]!.id, parent_identifier: "LCH-1" });
    const wrong = await call(context, "POST", `${agile}/backlog/`, {
      names: ["x"],
      kind: "story",
      parent_id: items[0]!.id,
    });
    expect(wrong.data).toEqual({ parent_id: ["Choose a top-level work item when adding tasks."] });
  });

  it("saves details against the item's version, merging estimates", async () => {
    const { context, agile, items } = await setup();
    const id = items[0]!.id;
    const saved = await call(context, "PATCH", `${agile}/items/${id}/`, {
      version: 0,
      severity: "critical",
      blocked_note: "Waiting on quote",
      role_points: { dev: "3" },
    });
    expect(saved.data).toMatchObject({
      severity: "critical",
      blocked_note: "Waiting on quote",
      version: 1,
      total_role_points: "3",
    });
    const again = await call(context, "PATCH", `${agile}/items/${id}/`, { version: 1, role_points: { ux: "1.5" } });
    expect(again.data).toMatchObject({ role_points: { dev: "3", ux: "1.5" }, total_role_points: "4.5", version: 2 });
    const blocked = await call(context, "GET", `${agile}/backlog/?blocked=true`);
    expect(names(blocked.data)).toEqual(["Book the venue"]);
  });

  it("reorders by moving one item between its neighbours", async () => {
    const { context, agile, items } = await setup();
    const moved = await call(context, "POST", `${agile}/items/${items[2]!.id}/reorder/`, {
      anchor_id: items[0]!.id,
      position: "before",
      order: "backlog",
    });
    expect(moved.data).toEqual({ detail: "Backlog order saved." });
    expect(names((await call(context, "GET", `${agile}/backlog/`)).data)).toEqual([
      "Invite speakers",
      "Book the venue",
      "Print badges",
    ]);
    await call(context, "POST", `${agile}/items/${items[2]!.id}/reorder/`, {
      anchor_id: items[1]!.id,
      position: "after",
    });
    expect(names((await call(context, "GET", `${agile}/backlog/`)).data)).toEqual([
      "Book the venue",
      "Print badges",
      "Invite speakers",
    ]);
    // The kanban order is separate.
    expect(names((await call(context, "GET", `${agile}/backlog/?order=kanban`)).data)[0]).toBe("Book the venue");
  });

  it("plans sprints: puts items and their tasks in a cycle and lists the sprint", async () => {
    const { context, base, agile, items } = await setup();
    await call(context, "POST", `${agile}/backlog/`, {
      names: ["Call caterer"],
      kind: "task",
      parent_id: items[0]!.id,
    });
    const cycle = await call(context, "POST", `${base}/cycles/`, { name: "Sprint 1" });
    const cycleId = String(cycle.data.id);
    const assigned = await call(context, "POST", `${agile}/assign/`, {
      issue_ids: [items[0]!.id],
      cycle_id: cycleId,
      include_children: true,
    });
    expect(assigned.data).toEqual({ updated: 2 });
    expect(new Set(names((await call(context, "GET", `${agile}/backlog/?cycle=${cycleId}`)).data))).toEqual(
      new Set(["Book the venue", "Call caterer"])
    );
    expect(names((await call(context, "GET", `${agile}/backlog/?cycle=backlog`)).data)).toEqual([
      "Print badges",
      "Invite speakers",
    ]);
    const sprints = await call(context, "GET", `${agile}/cycles/`);
    expect(sprints.data).toMatchObject({
      count: 1,
      results: [{ name: "Sprint 1", total: 2, completed: 0, blocked: 0 }],
    });
  });

  it("moves a card on the board, refusing a stale card", async () => {
    const { context, base, agile, items } = await setup();
    const states = (await call(context, "GET", `${base}/states/`)).data as unknown as { id: string }[];
    const item = items[1]!;
    const stale = await call(context, "POST", `${agile}/items/${item.id}/move/`, {
      version: 5,
      expected_state: item.state_id,
      state_id: states[0]!.id,
    });
    expect(stale).toEqual({ status: 409, data: { detail: "This card changed. Refresh the board before moving it." } });
    const archive = await call(context, "POST", `${agile}/items/${item.id}/move/`, {
      version: 0,
      expected_state: item.state_id,
      archive: true,
    });
    expect(archive.status).toBe(400);
  });

  it("votes once per person and links stories to epics", async () => {
    const { context, agile, items } = await setup();
    const vote = `${agile}/items/${items[0]!.id}/vote/`;
    expect((await call(context, "POST", vote, {})).data).toEqual({ votes: 1, voted: true });
    expect((await call(context, "POST", vote, {})).data).toEqual({ votes: 1, voted: true });
    expect((await call(context, "DELETE", vote)).data).toEqual({ votes: 0, voted: false });

    await call(context, "PATCH", `${agile}/items/${items[0]!.id}/`, { version: 0, kind: "epic" });
    const epics = await call(context, "GET", `${agile}/epics/?search=venue`);
    expect(epics.data).toMatchObject({ count: 1, results: [{ id: items[0]!.id, identifier: "LCH-1" }] });
    await call(context, "PATCH", `${agile}/items/${items[1]!.id}/`, { version: 0, epic_ids: [items[0]!.id] });
    const epic = await call(context, "GET", `${agile}/items/${items[0]!.id}/`);
    expect(epic.data).toMatchObject({ kind: "epic", linked_items: 1, completed_linked_items: 0 });
  });

  it("exports the filtered backlog as CSV, quoting formula-like text", async () => {
    const { context, agile } = await setup();
    await call(context, "POST", `${agile}/backlog/`, { names: ["=SUM(A1)"], kind: "issue" });
    const blob = (await call(context, "GET", `${agile}/backlog/?export=csv&kind=issue`)).data as unknown as Blob;
    const text = await blob.text();
    expect(text.split("\r\n")[0]).toMatch(/^Reference,Title,Classification/);
    expect(text).toContain("LCH-4,'=SUM(A1),issue");
  });
});
