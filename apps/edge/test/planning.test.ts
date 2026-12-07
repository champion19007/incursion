// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Cycles and modules (Phase 3): Django's rules from cycle/base.py, cycle/issue.py,
// cycle/archive.py, module/base.py, module/issue.py and module/archive.py.

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const day = (offset: number) => new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const withCycle = async (fields: Record<string, unknown> = {}) => {
  const p = await setupProject();
  const cycleId = uuid();
  expectCommitted(
    await p.run(
      p.member2,
      op("cycle", "create", cycleId, {
        project_id: p.projectId,
        name: "Sprint 1",
        start_date: day(-3),
        end_date: day(10),
        ...fields,
      })
    )
  );
  return { ...p, cycleId };
};

describe("cycles", () => {
  it("project admins and members create and change cycles; guests and outsiders cannot", async () => {
    const p = await withCycle();
    expectCommitted(await p.run(p.member, op("cycle", "update", p.cycleId, { name: "Sprint 1b" })));
    expectRejected(
      await p.run(p.guest, op("cycle", "create", uuid(), { project_id: p.projectId, name: "X" })),
      403,
      "member_required"
    );
    expectRejected(await p.run(p.guest, op("cycle", "update", p.cycleId, { name: "Y" })), 403, "member_required");
    expectRejected(await p.run(p.outsider, op("cycle", "update", p.cycleId, { name: "Z" })), 403, "member_required");
  });

  it("every project member sees cycles, guests included", async () => {
    const p = await withCycle();
    const ofGuest = await p.snapshot(p.guest);
    const ofOutsider = await p.snapshot(p.outsider);
    if (!ofGuest.ok || !ofOutsider.ok) throw new Error("snapshot failed");
    expect(ofGuest.value.entities.cycle?.map((c) => c.id)).toEqual([p.cycleId]);
    expect(ofOutsider.value.entities.cycle).toEqual([]);
  });

  it("the creator or a project admin deletes a cycle; another member cannot", async () => {
    const p = await withCycle();
    const byAdmin = uuid();
    expectCommitted(
      await p.run(p.member, op("cycle", "create", byAdmin, { project_id: p.projectId, name: "Admin's" }))
    );
    expectRejected(await p.run(p.member2, op("cycle", "delete", byAdmin)), 403, "project_admin_or_creator_required");
    expectCommitted(await p.run(p.member2, op("cycle", "delete", p.cycleId)));
    expectCommitted(await p.run(p.member, op("cycle", "delete", byAdmin)));
  });

  it("refuses an end date before the start date", async () => {
    const p = await setupProject();
    const result = await p.run(
      p.member,
      op("cycle", "create", uuid(), { project_id: p.projectId, name: "Bad", start_date: day(5), end_date: day(1) })
    );
    expectRejected(result, 400, "invalid_field");
  });

  it("moves work items into a cycle; guests cannot, even on their own items", async () => {
    const p = await withCycle();
    const { itemId } = await p.createItem(p.member2);
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { cycle_id: p.cycleId })));
    expect(await p.sql("SELECT cycle_id FROM work_items WHERE id = ?", itemId)).toEqual([{ cycle_id: p.cycleId }]);

    // A guest who created an item may edit it, but not plan it.
    await p.run(p.member, op("project", "update", p.projectId, { guest_view_all_features: true }));
    const guestItem = uuid();
    await p.sql(
      "INSERT INTO work_items (id, project_id, sequence_id, name, state_id, priority, sort_order, created_by, created_at, updated_at) VALUES (?, ?, 999, 'g', ?, 'none', 1, ?, 1, 1)",
      guestItem,
      p.projectId,
      p.defaultStateId,
      p.guest.id
    );
    expectCommitted(await p.run(p.guest, op("work_item", "update", guestItem, { name: "renamed" })));
    expectRejected(
      await p.run(p.guest, op("work_item", "update", guestItem, { cycle_id: p.cycleId })),
      403,
      "member_required"
    );
  });

  it("a completed cycle takes no new work items, but work can leave it", async () => {
    const p = await withCycle({ start_date: day(-20), end_date: day(-1) });
    const { itemId } = await p.createItem(p.member2);
    expectRejected(
      await p.run(p.member2, op("work_item", "update", itemId, { cycle_id: p.cycleId })),
      400,
      "cycle_completed"
    );
    // Put it in directly (as if done while the cycle ran), then take it out.
    await p.sql("UPDATE work_items SET cycle_id = ? WHERE id = ?", p.cycleId, itemId);
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { cycle_id: null })));
  });

  it("refuses a cycle from another project", async () => {
    const p = await withCycle();
    const other = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("project", "create", other, {
          name: "Other",
          identifier: `O${uuid()
            .slice(0, 4)
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, "X")}`,
        })
      )
    );
    const otherCycle = uuid();
    expectCommitted(await p.run(p.member, op("cycle", "create", otherCycle, { project_id: other, name: "Theirs" })));
    const { itemId } = await p.createItem(p.member2);
    expectRejected(
      await p.run(p.member2, op("work_item", "update", itemId, { cycle_id: otherCycle })),
      400,
      "invalid_field"
    );
  });

  it("archives only completed cycles, at the server's time", async () => {
    const running = await withCycle();
    expectRejected(
      await running.run(running.member2, op("cycle", "update", running.cycleId, { archived_at: 1 })),
      400,
      "cycle_not_finished"
    );
    const done = await withCycle({ start_date: day(-20), end_date: day(-1) });
    const result = expectCommitted(
      await done.run(done.member2, op("cycle", "update", done.cycleId, { archived_at: 1 }))
    );
    expect(Number(result.ops[0]!.op.fields.archived_at)).toBeGreaterThan(1_700_000_000);
  });

  it("deleting a cycle takes its work items out of it", async () => {
    const p = await withCycle();
    const { itemId } = await p.createItem(p.member2, {});
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { cycle_id: p.cycleId })));
    expectCommitted(await p.run(p.member2, op("cycle", "delete", p.cycleId)));
    expect(await p.sql("SELECT cycle_id FROM work_items WHERE id = ?", itemId)).toEqual([{ cycle_id: null }]);
  });
});

describe("modules", () => {
  const withModule = async (fields: Record<string, unknown> = {}) => {
    const p = await setupProject();
    const moduleId = uuid();
    expectCommitted(
      await p.run(p.member2, op("module", "create", moduleId, { project_id: p.projectId, name: "Payments", ...fields }))
    );
    return { ...p, moduleId };
  };

  it("has the same create, change and delete rules as cycles", async () => {
    const p = await withModule();
    expectRejected(
      await p.run(p.guest, op("module", "create", uuid(), { project_id: p.projectId, name: "X" })),
      403,
      "member_required"
    );
    expectCommitted(await p.run(p.member, op("module", "update", p.moduleId, { status: "in-progress" })));
    const byAdmin = uuid();
    expectCommitted(
      await p.run(p.member, op("module", "create", byAdmin, { project_id: p.projectId, name: "Admin's" }))
    );
    expectRejected(await p.run(p.member2, op("module", "delete", byAdmin)), 403, "project_admin_or_creator_required");
    expectCommitted(await p.run(p.member2, op("module", "delete", p.moduleId)));
  });

  it("leads and members must be project members", async () => {
    const p = await withModule();
    expectRejected(
      await p.run(p.member, op("module", "update", p.moduleId, { lead_id: p.outsider.id })),
      400,
      "invalid_field"
    );
    expectRejected(
      await p.run(p.member, op("module", "update", p.moduleId, { member_ids: [p.member2.id, p.admin.id] })),
      400,
      "invalid_field"
    );
    expectCommitted(
      await p.run(
        p.member,
        op("module", "update", p.moduleId, { lead_id: p.member2.id, member_ids: [p.member2.id, p.guest.id] })
      )
    );
  });

  it("puts work items in several modules; deleting a module removes it from them", async () => {
    const p = await withModule();
    const second = uuid();
    expectCommitted(await p.run(p.member, op("module", "create", second, { project_id: p.projectId, name: "Search" })));
    const { itemId } = await p.createItem(p.member2);
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { module_ids: [p.moduleId, second] })));
    expectCommitted(await p.run(p.member2, op("module", "delete", p.moduleId)));
    expect(await p.sql("SELECT module_ids FROM work_items WHERE id = ?", itemId)).toEqual([
      { module_ids: JSON.stringify([second]) },
    ]);
  });

  it("archives only completed or cancelled modules", async () => {
    const p = await withModule();
    expectRejected(
      await p.run(p.member2, op("module", "update", p.moduleId, { archived_at: 1 })),
      400,
      "module_not_finished"
    );
    expectCommitted(
      await p.run(p.member2, op("module", "update", p.moduleId, { status: "cancelled", archived_at: 1 }))
    );
  });
});

describe("project feature switches", () => {
  it("are on by default and only project admins change them", async () => {
    const p = await setupProject();
    expect(
      await p.sql("SELECT cycle_view, module_view, issue_views_view FROM projects WHERE id = ?", p.projectId)
    ).toEqual([{ cycle_view: 1, module_view: 1, issue_views_view: 1 }]);
    expectRejected(
      await p.run(p.member2, op("project", "update", p.projectId, { cycle_view: false })),
      403,
      "project_admin_required"
    );
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { cycle_view: false })));
  });

  it("keep the optional modules off until a project admin switches one on", async () => {
    const p = await setupProject();
    const modules = "SELECT agile_view, planning_view, boards_view, costs_view FROM projects WHERE id = ?";
    expect(await p.sql(modules, p.projectId)).toEqual([
      { agile_view: 0, planning_view: 0, boards_view: 0, costs_view: 0 },
    ]);
    expectRejected(
      await p.run(p.member2, op("project", "update", p.projectId, { agile_view: true })),
      403,
      "project_admin_required"
    );
    expectCommitted(
      await p.run(p.member, op("project", "update", p.projectId, { agile_view: true, costs_view: true }))
    );
    expect(await p.sql(modules, p.projectId)).toEqual([
      { agile_view: 1, planning_view: 0, boards_view: 0, costs_view: 1 },
    ]);
  });
});
