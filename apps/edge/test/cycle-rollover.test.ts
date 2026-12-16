// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Cycle rollover (workspace-do.ts rollOverCycles): unfinished work moves on when a cycle ends.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { workspaceStub } from "../src/auth/stub";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

// Dates are far ahead: an ended cycle takes no new work items, so past dates would make the setup fail.
describe("cycle rollover", () => {
  it("moves an ended cycle's unfinished work to the next cycle, once", async () => {
    const p = await setupProject();
    const [sprint1, sprint2] = [uuid(), uuid()];
    expectCommitted(
      await p.run(
        p.member,
        op("cycle", "create", sprint1, {
          project_id: p.projectId,
          name: "Sprint 1",
          start_date: "2099-12-01",
          end_date: "2099-12-14",
        })
      )
    );
    expectCommitted(
      await p.run(
        p.member,
        op("cycle", "create", sprint2, {
          project_id: p.projectId,
          name: "Sprint 2",
          start_date: "2099-12-15",
          end_date: "2099-12-28",
        })
      )
    );
    const { itemId: unfinished } = await p.createItem(p.member, { name: "Still going", cycle_id: sprint1 });
    const { itemId: finished } = await p.createItem(p.member, { name: "Done", cycle_id: sprint1 });
    const stub = workspaceStub(env, p.workspace.id);
    await runInDurableObject(stub, (_instance, state) => {
      const done = state.storage.sql
        .exec<{ id: string }>("SELECT id FROM states WHERE project_id = ? AND state_group = 'completed'", p.projectId)
        .one().id;
      state.storage.sql.exec("UPDATE work_items SET state_id = ? WHERE id = ?", done, finished);
    });

    const cycleOf = (itemId: string) =>
      runInDurableObject(
        stub,
        (_instance, state) =>
          state.storage.sql.exec<{ cycle_id: string }>("SELECT cycle_id FROM work_items WHERE id = ?", itemId).one()
            .cycle_id
      );
    const rollOver = (today: string) => runInDurableObject(stub, (instance) => instance.rollOverCycles(today));

    // Sprint 1 has not ended yet.
    expect(await rollOver("2099-12-14")).toBe(0);
    expect(await rollOver("2099-12-15")).toBe(1);
    expect(await cycleOf(unfinished)).toBe(sprint2);
    expect(await cycleOf(finished)).toBe(sprint1);
    // Each cycle rolls over once, even if work is put back into it later.
    expect(await rollOver("2099-12-16")).toBe(0);
  });

  it("waits for a next cycle before moving anything", async () => {
    const p = await setupProject();
    const sprint = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("cycle", "create", sprint, {
          project_id: p.projectId,
          name: "Only",
          start_date: "2099-12-01",
          end_date: "2099-12-14",
        })
      )
    );
    const { itemId } = await p.createItem(p.member, { name: "Waiting", cycle_id: sprint });
    const stub = workspaceStub(env, p.workspace.id);
    expect(await runInDurableObject(stub, (instance) => instance.rollOverCycles("2099-12-20"))).toBe(0);
    expectCommitted(
      await p.run(
        p.member,
        op("cycle", "create", uuid(), {
          project_id: p.projectId,
          name: "Next",
          start_date: "2099-12-21",
          end_date: "2100-01-03",
        })
      )
    );
    expect(await runInDurableObject(stub, (instance) => instance.rollOverCycles("2099-12-22"))).toBe(1);
    expect(
      await runInDurableObject(
        stub,
        (_instance, state) =>
          state.storage.sql.exec<{ cycle_id: string }>("SELECT cycle_id FROM work_items WHERE id = ?", itemId).one()
            .cycle_id
      )
    ).not.toBe(sprint);
  });
});
