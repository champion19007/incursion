// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Agile report snapshots (Phase 4): Django's totals and capture from agile_operations.py.

import { agileSnapshotId, agileTotals } from "@plane/edge-sync";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import type { TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const today = () => new Date().toISOString().slice(0, 10);

const record = async (p: TProject, actor: TTestUser) => {
  const id = agileSnapshotId(p.projectId, today());
  const [row] = await p.sql("SELECT 1 FROM agile_snapshots WHERE id = ?", id);
  return p.run(
    actor,
    row
      ? op("agile_snapshot", "update", id, { captured_at: 1 })
      : op("agile_snapshot", "create", id, { project_id: p.projectId, captured_at: 1 })
  );
};

const totalsOf = async (p: TProject, scopeId: string) => {
  const [row] = await p.sql("SELECT totals FROM agile_snapshots WHERE id = ?", agileSnapshotId(scopeId, today()));
  return row ? JSON.parse(String(row.totals)) : undefined;
};

describe("agile totals", () => {
  it("count stories and issues, their points and what is done, blocked or unestimated", () => {
    const totals = agileTotals(
      [
        { kind: "story", state_group: "completed", role_points: '{"dev":"3","ux":"1.5"}' },
        { kind: "issue", blocked_note: "Waiting", role_points: '{"dev":"0.25"}' },
        // Tasks and epics are not counted, but iocaine is counted whatever the kind.
        { kind: "task", is_iocaine: 1, role_points: '{"dev":"8"}' },
        { kind: "epic" },
        // Without agile details: a top-level item is a story, a child a task.
        { parent_id: null },
        { parent_id: "parent" },
      ],
      ["dev", "ux"]
    );
    expect(totals).toEqual({
      total: 3,
      completed: 1,
      blocked: 1,
      points: "4.75",
      completed_points: "4.5",
      unestimated: 2,
      iocaine: 1,
    });
    expect(agileTotals([], []).points).toBe("0");
    // The estimate chosen on a work item counts where no role gave points, and only there.
    expect(
      agileTotals(
        [
          { kind: "story", state_group: "completed", estimate_value: "5" },
          { kind: "story", role_points: '{"dev":"2"}', estimate_value: "8" },
          { kind: "story", estimate_value: null },
        ],
        ["dev"]
      )
    ).toMatchObject({ points: "7", completed_points: "5", unestimated: 1 });
  });
});

describe("agile report snapshots", () => {
  it("a project admin or member records today's snapshot for the project and its cycles", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const cycleId = uuid();
    expectCommitted(
      await p.run(p.member, op("cycle", "create", cycleId, { project_id: p.projectId, name: "Sprint 1" }))
    );
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { cycle_id: cycleId })));
    await p.createItem(p.member);
    const first = expectCommitted(await record(p, p.member2));
    expect(first.ops.map((o) => o.op.entityId)).toEqual([
      agileSnapshotId(p.projectId, today()),
      agileSnapshotId(cycleId, today()),
    ]);
    expect(await totalsOf(p, p.projectId)).toMatchObject({ total: 2, completed: 0 });
    expect(await totalsOf(p, cycleId)).toMatchObject({ total: 1 });

    // Recording again the same day updates the same rows.
    const [done] = await p.sql("SELECT id FROM states WHERE project_id = ? AND name = 'Done'", p.projectId);
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { state_id: done!.id })));
    expectCommitted(await record(p, p.member));
    expect(await totalsOf(p, cycleId)).toMatchObject({ total: 1, completed: 1 });
    expect(await p.sql("SELECT count(*) AS n FROM agile_snapshots")).toEqual([{ n: 2 }]);
  });

  it("only the server works out the numbers, and only for today", async () => {
    const p = await setupProject();
    const id = agileSnapshotId(p.projectId, today());
    expectRejected(
      await p.run(p.member, op("agile_snapshot", "create", id, { project_id: p.projectId, totals: "{}" })),
      400,
      "invalid_field"
    );
    expectRejected(
      await p.run(
        p.member,
        op("agile_snapshot", "create", agileSnapshotId(p.projectId, "2020-01-01"), {
          project_id: p.projectId,
          captured_at: 1,
        })
      ),
      400,
      "snapshot_day"
    );
    expectRejected(await record(p, p.guest), 403, "member_required");
    expectRejected(await record(p, p.outsider), 403, "not_a_project_member");
    expectCommitted(await record(p, p.member));
    expectRejected(await p.run(p.member, op("agile_snapshot", "delete", id)), 400, "snapshot_not_deletable");
  });

  it("a role without view reports cannot record one", async () => {
    const p = await setupProject();
    expectCommitted(
      await p.run(
        p.member,
        op("agile_config", "create", uuid(), {
          project_id: p.projectId,
          version: 0,
          roles: [{ id: "r", name: "R", permissions: ["view_work", "edit_work"], members: [p.member2.id] }],
        })
      )
    );
    expectRejected(await record(p, p.member2), 403, "role_forbids_view_reports");
  });

  it("the daily alarm records every project once a day; guests do not see snapshots", async () => {
    const p = await setupProject();
    await p.createItem(p.member);
    const run = (day: string) => runInDurableObject(p.stub, (instance: WorkspaceDO) => instance.dailySnapshots(day));
    await run(today());
    await run(today());
    expect(await p.sql("SELECT day, scope, created_by FROM agile_snapshots")).toEqual([
      { day: today(), scope: "project", created_by: "system" },
    ]);
    for (const [user, count] of [
      [p.member2, 1],
      [p.guest, 0],
    ] as const) {
      const snapshot = await p.snapshot(user);
      if (!snapshot.ok) throw new Error("snapshot failed");
      expect(snapshot.value.entities.agile_snapshot ?? []).toHaveLength(count);
    }
  });
});
