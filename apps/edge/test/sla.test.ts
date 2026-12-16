// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Service level agreements: hours per priority, the clock on each work item, and the alerts.

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { WORKSPACE_MIGRATIONS } from "../src/workspace/schema";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import { expectCommitted, expectRejected, op, setupProject } from "./sync-helpers";

const HOUR_MS = 3600 * 1000;

describe("SLAs", () => {
  it("keeps hours for known priorities only, from 1 to 8760", async () => {
    const p = await setupProject();
    expect(await p.sql("SELECT sla_hours FROM projects WHERE id = ?", p.projectId)).toEqual([{ sla_hours: "{}" }]);
    expectCommitted(
      await p.run(p.member, op("project", "update", p.projectId, { sla_hours: { urgent: 4, high: 24 } }))
    );
    expect(await p.sql("SELECT sla_hours FROM projects WHERE id = ?", p.projectId)).toEqual([
      { sla_hours: '{"urgent":4,"high":24}' },
    ]);
    const bad = [{ none: 4 }, { urgent: 0 }, { urgent: 1.5 }, { low: 9000 }, [4]];
    const results = await Promise.all(
      bad.map((sla_hours) => p.run(p.member, op("project", "update", p.projectId, { sla_hours })))
    );
    for (const result of results) expectRejected(result, 400, "invalid_field");
    // A guest cannot change the project's settings.
    expectRejected(
      await p.run(p.guest, op("project", "update", p.projectId, { sla_hours: {} })),
      403,
      "project_admin_required"
    );
  });

  it("starts the clock for a priority with hours, restarts it on a new one, and stops it on one without", async () => {
    const p = await setupProject();
    expectCommitted(
      await p.run(p.member, op("project", "update", p.projectId, { sla_hours: { urgent: 4, high: 24 } }))
    );
    const urgent = await p.createItem(p.member, { priority: "urgent" });
    const none = await p.createItem(p.member);
    expectCommitted(urgent.result);
    const startedAt = async (id: string) =>
      (await p.sql("SELECT sla_started_at FROM work_items WHERE id = ?", id))[0]?.sla_started_at;
    expect(await startedAt(urgent.itemId)).toEqual(expect.any(Number));
    expect(await startedAt(none.itemId)).toBeNull();
    expectCommitted(await p.run(p.member, op("work_item", "update", urgent.itemId, { priority: "low" })));
    expect(await startedAt(urgent.itemId)).toBeNull();
    expectCommitted(await p.run(p.member, op("work_item", "update", none.itemId, { priority: "high" })));
    expect(await startedAt(none.itemId)).toEqual(expect.any(Number));
    // Clients cannot set the clock themselves.
    expectRejected(
      await p.run(p.member, op("work_item", "update", none.itemId, { sla_started_at: 1 })),
      400,
      "invalid_field"
    );
  });

  it("alerts the item's followers once at risk and once breached, and not for completed items", async () => {
    const p = await setupProject();
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { sla_hours: { urgent: 4 } })));
    const open = await p.createItem(p.member, { priority: "urgent", assignee_ids: [p.member2.id] });
    const done = await p.createItem(p.member, { priority: "urgent" });
    const [completed] = await p.sql(
      "SELECT id FROM states WHERE project_id = ? AND state_group = 'completed' LIMIT 1",
      p.projectId
    );
    expectCommitted(await p.run(p.member, op("work_item", "update", done.itemId, { state_id: completed!.id })));
    const runSla = (nowMs: number) => runInDurableObject(p.stub, (instance: WorkspaceDO) => instance.runSla(nowMs));
    const alerts = () =>
      p.sql(
        "SELECT receiver_id, work_item_id, verb, new_value FROM notifications WHERE field = 'sla' ORDER BY verb, receiver_id"
      );

    await runSla(Date.now() + 2 * HOUR_MS);
    expect(await alerts()).toEqual([]);

    await runSla(Date.now() + 3.5 * HOUR_MS);
    await runSla(Date.now() + 3.6 * HOUR_MS);
    const atRisk = await alerts();
    expect(atRisk.map((n) => n.receiver_id).toSorted()).toEqual([p.member.id, p.member2.id].toSorted());
    expect(atRisk.every((n) => n.verb === "at_risk" && n.work_item_id === open.itemId)).toBe(true);
    expect(atRisk[0]!.new_value).toBe("Urgent: within 4 hours");

    await runSla(Date.now() + 5 * HOUR_MS);
    await runSla(Date.now() + 6 * HOUR_MS);
    expect((await alerts()).filter((n) => n.verb === "breached")).toHaveLength(2);
  });

  it("adds the columns to existing projects and work items, empty (workspace v54)", async () => {
    const p = await setupProject();
    const item = await p.createItem(p.member);
    const sla = WORKSPACE_MIGRATIONS.find((m) => m.version === 54)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE sla_alerts");
      sql.exec("ALTER TABLE work_items DROP COLUMN sla_started_at");
      sql.exec("ALTER TABLE projects DROP COLUMN sla_hours");
      state.storage.transactionSync(() => sla.up(sql));
      expect(sql.exec("SELECT DISTINCT sla_hours FROM projects").toArray()).toEqual([{ sla_hours: "{}" }]);
      expect(sql.exec("SELECT id, sla_started_at FROM work_items").toArray()).toEqual([
        { id: item.itemId, sla_started_at: null },
      ]);
    });
  });
});
