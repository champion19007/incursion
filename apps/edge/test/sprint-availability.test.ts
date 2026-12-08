// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// A sprint's availability: the points the team can take on (Taiga's "disponibility").

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { WORKSPACE_MIGRATIONS } from "../src/workspace/schema";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

describe("sprint availability", () => {
  it("keeps a number of points, cleared with null, and refuses negative or absurd values", async () => {
    const p = await setupProject();
    const cycleId = uuid();
    expectCommitted(await p.run(p.member, op("cycle", "create", cycleId, { project_id: p.projectId, name: "Sprint" })));
    expectCommitted(await p.run(p.member, op("cycle", "update", cycleId, { availability: 12.5 })));
    expect(await p.sql("SELECT availability FROM cycles WHERE id = ?", cycleId)).toEqual([{ availability: 12.5 }]);
    expectRejected(await p.run(p.member, op("cycle", "update", cycleId, { availability: -1 })), 400, "invalid_field");
    expectRejected(await p.run(p.member, op("cycle", "update", cycleId, { availability: 1e9 })), 400, "invalid_field");
    expectCommitted(await p.run(p.member, op("cycle", "update", cycleId, { availability: null })));
    expect(await p.sql("SELECT availability FROM cycles WHERE id = ?", cycleId)).toEqual([{ availability: null }]);
  });

  it("adds the column to existing sprints, empty (workspace v37)", async () => {
    const p = await setupProject();
    const cycleId = uuid();
    expectCommitted(await p.run(p.member, op("cycle", "create", cycleId, { project_id: p.projectId, name: "Old" })));
    const availability = WORKSPACE_MIGRATIONS.find((m) => m.version === 37)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("ALTER TABLE cycles DROP COLUMN availability");
      state.storage.transactionSync(() => availability.up(sql));
      expect(sql.exec("SELECT id, availability FROM cycles").toArray()).toEqual([{ id: cycleId, availability: null }]);
    });
  });

  it("adds an empty snooze to existing notifications (workspace v38)", async () => {
    const p = await setupProject();
    const snooze = WORKSPACE_MIGRATIONS.find((m) => m.version === 38)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("ALTER TABLE notifications DROP COLUMN snoozed_till");
      state.storage.transactionSync(() => snooze.up(sql));
      expect(
        sql.exec("SELECT name FROM pragma_table_info('notifications') WHERE name = 'snoozed_till'").toArray()
      ).toEqual([{ name: "snoozed_till" }]);
    });
  });

  it("keeps a project's due-soon days from 0 to 365, starting at 0 (workspace v41)", async () => {
    const p = await setupProject();
    expect(await p.sql("SELECT due_soon_days FROM projects WHERE id = ?", p.projectId)).toEqual([{ due_soon_days: 0 }]);
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { due_soon_days: 5 })));
    expectRejected(
      await p.run(p.member, op("project", "update", p.projectId, { due_soon_days: 400 })),
      400,
      "invalid_field"
    );
    expectRejected(
      await p.run(p.member, op("project", "update", p.projectId, { due_soon_days: 1.5 })),
      400,
      "invalid_field"
    );
    const warning = WORKSPACE_MIGRATIONS.find((m) => m.version === 41)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("ALTER TABLE projects DROP COLUMN due_soon_days");
      state.storage.transactionSync(() => warning.up(sql));
      expect(sql.exec("SELECT DISTINCT due_soon_days FROM projects").toArray()).toEqual([{ due_soon_days: 0 }]);
    });
  });
});
