// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Insights (workspace-do.ts insights, index.ts /insights).

import { describe, expect, it } from "vitest";
import { call, callJson } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

type TInsights = {
  weeks: { start: string; created: number; completed: number }[];
  cycle_time: { median: number | null; items: number };
  lead_time: { median: number | null; items: number };
  open: { total: number; by_priority: { key: string; count: number }[]; by_state: { key: string; count: number }[] };
  cycles: { name: string; scope: number; completed: number }[];
  completed_items: { key: string; name: string }[];
};

describe("insights", () => {
  it("counts created and completed work, cycle and lead times, open work and cycle velocity", async () => {
    const p = await setupProject();
    const cycleId = uuid();
    const today = new Date().toISOString().slice(0, 10);
    expectCommitted(
      await p.run(p.member, op("cycle", "create", cycleId, { project_id: p.projectId, name: "Now", start_date: today }))
    );
    const { itemId: shipped } = await p.createItem(p.member, { name: "Shipped", cycle_id: cycleId });
    await p.createItem(p.member, { name: "Urgent open", priority: "urgent", cycle_id: cycleId });
    await p.createItem(p.member, { name: "Backlog open" });
    const states = await p.sql("SELECT id, state_group FROM states WHERE project_id = ?", p.projectId);
    const stateIn = (group: string) => String(states.find((s) => s.state_group === group)!.id);
    expectCommitted(await p.run(p.member, op("work_item", "update", shipped, { state_id: stateIn("started") })));
    expectCommitted(await p.run(p.member, op("work_item", "update", shipped, { state_id: stateIn("completed") })));

    const path = `/api/workspaces/${p.workspace.slug}/insights`;
    const { body } = await callJson<TInsights>(path, { token: p.member.token });
    expect(body.weeks).toHaveLength(12);
    expect(body.weeks.at(-1)).toMatchObject({ created: 3, completed: 1 });
    expect(body.cycle_time.items).toBe(1);
    expect(body.lead_time.items).toBe(1);
    expect(body.open.total).toBe(2);
    expect(body.open.by_priority.find((row) => row.key === "urgent")?.count).toBe(1);
    expect(body.cycles).toEqual([expect.objectContaining({ name: "Now", scope: 2, completed: 1 })]);
    expect(body.completed_items.map((item) => item.name)).toEqual(["Shipped"]);

    // One project at a time; never one the person is not in.
    expect(
      (await callJson<TInsights>(`${path}?project=${p.projectId}`, { token: p.member.token })).body.open.total
    ).toBe(2);
    expect((await call(`${path}?project=${p.projectId}`, { token: p.admin.token })).status).toBe(404);

    // A guest who sees only their own work items learns nothing about the others.
    const guest = (
      await callJson<TInsights & { flow: { completed: number }[]; time_in_state: unknown[] }>(path, {
        token: p.guest.token,
      })
    ).body;
    expect(guest.completed_items).toEqual([]);
    expect(guest.open.total).toBe(0);
    expect(guest.weeks.at(-1)).toMatchObject({ created: 0, completed: 0 });
    expect(guest.flow.at(-1)!.completed).toBe(0);
    expect(guest.time_in_state).toEqual([]);
  });

  it("draws cumulative flow and time in state from the state history", async () => {
    const p = await setupProject();
    const { itemId: moved } = await p.createItem(p.member, { name: "Moved" });
    await p.createItem(p.member, { name: "Waiting" });
    const states = await p.sql("SELECT id, name, state_group FROM states WHERE project_id = ?", p.projectId);
    const started = states.find((s) => s.state_group === "started")!;
    const completed = states.find((s) => s.state_group === "completed")!;
    const defaultGroup = String(states.find((s) => s.id === p.defaultStateId)!.state_group);
    expectCommitted(await p.run(p.member, op("work_item", "update", moved, { state_id: started.id })));
    expectCommitted(await p.run(p.member, op("work_item", "update", moved, { state_id: completed.id })));

    // Made five days ago, started three days ago, done yesterday (each at 01:00 UTC).
    const DAY = 24 * 60 * 60;
    const midnight = Math.floor(Date.now() / 1000 / DAY) * DAY;
    await p.sql("UPDATE work_items SET created_at = ? WHERE id = ?", midnight - 5 * DAY + 3600, moved);
    const backdate = (stateId: unknown, daysAgo: number) =>
      p.sql(
        "UPDATE work_item_activities SET created_at = ? WHERE work_item_id = ? AND field = 'state' AND new_identifier = ?",
        midnight - daysAgo * DAY + 3600,
        moved,
        stateId
      );
    await backdate(started.id, 3);
    await backdate(completed.id, 1);

    type TFlow = { date: string; backlog: number; unstarted: number; started: number; completed: number };
    const { body } = await callJson<{
      weeks: { start: string }[];
      flow: TFlow[];
      time_in_state: { state: string; average: number; median: number; stays: number }[];
    }>(`/api/workspaces/${p.workspace.slug}/insights?project=${p.projectId}`, { token: p.member.token });
    const day = (daysAgo: number) =>
      body.flow.find((row) => row.date === new Date((midnight - daysAgo * DAY) * 1000).toISOString().slice(0, 10))!;

    expect(body.flow[0]!.date).toBe(body.weeks[0]!.start);
    expect(body.flow.at(-1)!.date).toBe(new Date(midnight * 1000).toISOString().slice(0, 10));
    expect(day(6)).toMatchObject({ backlog: 0, unstarted: 0, started: 0, completed: 0 });
    expect(day(4)).toMatchObject({ [defaultGroup]: 1, started: 0, completed: 0 });
    expect(day(2)).toMatchObject({ started: 1, completed: 0 });
    expect(day(0)).toMatchObject({ [defaultGroup]: 1, started: 0, completed: 1 });
    expect(body.time_in_state).toEqual([{ state: started.name, average: 2, median: 2, stays: 1 }]);
  });
});
