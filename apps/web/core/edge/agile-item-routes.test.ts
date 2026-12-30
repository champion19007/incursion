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

  it("offers only open, unplanned work to plan, with tasks under their story", async () => {
    const { context, base, agile, items } = await setup();
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const sprint = async (name: string, from?: number, to?: number) =>
      String(
        (
          await call(context, "POST", `${base}/cycles/`, {
            name,
            ...(from === undefined ? {} : { start_date: day(from), end_date: day(to!) }),
          })
        ).data.id
      );
    await sprint("No dates");
    const next = await sprint("Next", 10, 20);
    const ended = await sprint("Ended", -20, -10);
    await sprint("Now", -2, 5);
    await call(context, "POST", `${agile}/backlog/`, {
      names: ["Call caterer"],
      kind: "task",
      parent_id: items[0]!.id,
    });
    await call(context, "POST", `${agile}/backlog/`, { names: ["Conference"], kind: "epic" });
    await call(context, "PATCH", `${base}/issues/${items[1]!.id}/`, { cycle_id: ended });
    await call(context, "POST", `${agile}/assign/`, { issue_ids: [items[2]!.id], cycle_id: next });

    const cycles = (await call(context, "GET", `${agile}/cycles/`)).data as unknown as {
      results: { name: string; status: string }[];
    };
    expect(cycles.results.map((cycle) => [cycle.name, cycle.status])).toEqual([
      ["Now", "current"],
      ["Next", "upcoming"],
      ["No dates", "draft"],
      ["Ended", "ended"],
    ]);
    const toPlan = async () => names((await call(context, "GET", `${agile}/backlog/?cycle=backlog&open=true`)).data);
    expect(await toPlan()).toEqual(["Book the venue", "Call caterer", "Print badges"]);

    const done = await call(context, "POST", `${base}/states/`, { name: "Done", group: "completed", color: "#0a0" });
    await call(context, "PATCH", `${base}/issues/${items[0]!.id}/`, { state_id: done.data.id });
    // The task stays, on its own, when its story is done.
    expect(await toPlan()).toEqual(["Print badges", "Call caterer"]);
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
  });

  it("archives a card, hides it everywhere but the archive, and restores it", async () => {
    const { context, base, agile, items } = await setup();
    const item = items[1]!;
    const archived = await call(context, "POST", `${agile}/items/${item.id}/move/`, {
      version: item.version,
      expected_state: item.state_id,
      archive: true,
    });
    expect(archived.data).toEqual({ archived: true });

    expect(names((await call(context, "GET", `${agile}/backlog/`)).data)).toEqual([
      "Book the venue",
      "Invite speakers",
    ]);
    expect((await call(context, "GET", `${agile}/items/${item.id}/`)).status).toBe(404);
    const native = (await call(context, "GET", `${base}/issues/`)).data as unknown as { results?: { name: string }[] };
    expect(JSON.stringify(native)).not.toContain("Print badges");

    const list = await call(context, "GET", `${agile}/archive/`);
    expect(list.data).toMatchObject({ count: 1, next_page: null });
    const [entry] = (list.data as unknown as { results: Record<string, unknown>[] }).results;
    expect(entry).toMatchObject({ id: item.id, name: "Print badges", identifier: "LCH-2" });
    expect(typeof entry!.archived_at).toBe("string");

    expect((await call(context, "POST", `${agile}/archive/`, { issue_id: items[0]!.id })).status).toBe(404);
    expect((await call(context, "POST", `${agile}/archive/`, { issue_id: item.id })).data).toEqual({ restored: true });
    expect(names((await call(context, "GET", `${agile}/backlog/`)).data)).toContain("Print badges");
    expect((await call(context, "GET", `${agile}/archive/`)).data).toMatchObject({ count: 0 });
  });

  it("lists where work can be moved, and refuses a stale item", async () => {
    const { context, agile, items } = await setup();
    const item = items[0]!;
    expect((await call(context, "GET", `${agile}/items/${item.id}/transfer/`)).data).toEqual([]);
    const other = await call(context, "POST", "/api/workspaces/acme/projects/", { name: "Archive", identifier: "ARC" });
    expect((await call(context, "GET", `${agile}/items/${item.id}/transfer/`)).data).toEqual([
      { id: other.data.id, name: "Archive", identifier: "ARC" },
    ]);
    const stale = await call(context, "POST", `${agile}/items/${item.id}/transfer/`, {
      project_id: other.data.id,
      updated_at: "2001-01-01T00:00:00.000Z",
    });
    expect(stale).toEqual({
      status: 409,
      data: { detail: "The work item changed. Reload before transferring." },
    });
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

  it("shows a sprint's planned points and sets how many the team can take on", async () => {
    const { context, base, agile } = await setup();
    const cycle = await call(context, "POST", `${base}/cycles/`, { name: "Sprint A" });
    const cycleId = String(cycle.data.id);
    const sprint = async () =>
      (
        (await call(context, "GET", `${agile}/cycles/`)).data as unknown as { results: Record<string, unknown>[] }
      ).results.find((row) => row.id === cycleId);
    expect(await sprint()).toMatchObject({ points: "0", availability: null });
    expect(
      (await call(context, "POST", `${agile}/cycles/${cycleId}/availability/`, { availability: 20 })).data
    ).toEqual({
      availability: 20,
    });
    expect(await sprint()).toMatchObject({ availability: 20 });
    await call(context, "POST", `${agile}/cycles/${cycleId}/availability/`, { availability: "" });
    expect(await sprint()).toMatchObject({ availability: null });
    expect((await call(context, "POST", `${agile}/cycles/elsewhere/availability/`, { availability: 3 })).status).toBe(
      404
    );
  });

  it("lists the team with what each member has open, closed and created", async () => {
    const { context, agile, base, items } = await setup();
    const states = (await call(context, "GET", `${base}/states/`)).data as unknown as { id: string; group: string }[];
    const done = states.find((state) => state.group === "completed");
    await call(context, "PATCH", `${base}/issues/${items[0]!.id}/`, { assignee_ids: ["user-alice"] });
    await call(context, "PATCH", `${base}/issues/${items[1]!.id}/`, {
      assignee_ids: ["user-alice"],
      ...(done ? { state_id: done.id } : {}),
    });
    const team = (await call(context, "GET", `${agile}/team/`)).data as unknown as Record<string, unknown>[];
    expect(team.find((member) => member.user_id === "user-alice")).toMatchObject({
      display_name: "Alice",
      open: done ? 1 : 2,
      closed: done ? 1 : 0,
      created: 3,
    });
  });
});
