// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Moving work between projects (Phase 4i): Django's rules from app/views/agile_transfer.py.

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

/** setupProject's Alpha, plus Beta: the same person is admin of both; member2 and guest are in Alpha only. */
const setup = async () => {
  const p = await setupProject();
  const targetId = uuid();
  expectCommitted(await p.run(p.member, op("project", "create", targetId, { name: "Beta", identifier: "BET" })));
  const transfer = (actor: typeof p.member, itemId: string, to = targetId) =>
    p.run(actor, op("work_item", "update", itemId, { project_id: to }));
  return { ...p, targetId, transfer };
};

describe("moving work to another project", () => {
  it("moves an item and what is beneath it, keeping ids and renumbering in the target", async () => {
    const p = await setup();
    const labelId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("label", "create", labelId, { project_id: p.projectId, name: "Urgent", color: "#ff0000" })
      )
    );
    const existing = uuid();
    expectCommitted(
      await p.run(p.member, op("work_item", "create", existing, { project_id: p.targetId, name: "Already in Beta" }))
    );
    const { itemId: other } = await p.createItem(p.member, { name: "Stays" });
    const { itemId: root } = await p.createItem(p.member, {
      name: "Story",
      label_ids: [labelId],
      assignee_ids: [p.member.id, p.member2.id],
    });
    const { itemId: child } = await p.createItem(p.member2, { name: "Task", parent_id: root });
    const commentId = uuid();
    expectCommitted(
      await p.run(p.member2, op("comment", "create", commentId, { work_item_id: root, body_html: "<p>Note</p>" }))
    );
    expectCommitted(await p.run(p.member, op("vote", "create", uuid(), { work_item_id: root })));
    expectCommitted(await p.run(p.member2, op("vote", "create", uuid(), { work_item_id: root })));
    expectCommitted(await p.run(p.member, op("agile_item", "create", root, { version: 0, severity: "critical" })));

    const result = expectCommitted(await p.transfer(p.member, root));

    const moved = await p.sql(
      "SELECT id, project_id, sequence_id, parent_id, assignee_ids, label_ids, cycle_id FROM work_items WHERE id IN (?, ?) ORDER BY sequence_id",
      root,
      child
    );
    expect(moved.map((row) => [row.id, row.project_id, row.sequence_id, row.parent_id])).toEqual([
      [root, p.targetId, 2, null],
      [child, p.targetId, 3, root],
    ]);
    // Only the target's members stay assigned; the label is matched by name, made when missing.
    expect(JSON.parse(String(moved[0]!.assignee_ids))).toEqual([p.member.id]);
    const [label] = await p.sql("SELECT id, name FROM labels WHERE project_id = ?", p.targetId);
    expect(label).toMatchObject({ name: "Urgent" });
    expect(JSON.parse(String(moved[0]!.label_ids))).toEqual([label!.id]);
    // The state is the target's own state of the same name.
    const states = await p.sql(
      "SELECT s.project_id FROM work_items w JOIN states s ON s.id = w.state_id WHERE w.id = ?",
      root
    );
    expect(states[0]!.project_id).toBe(p.targetId);

    expect(await p.sql("SELECT id, project_id FROM comments WHERE work_item_id = ?", root)).toEqual([
      { id: commentId, project_id: p.targetId },
    ]);
    // Like every row of the item, a moved comment is seen by who may see the item (its creator, for a guest).
    const [{ created_by: creator }] = await p.sql("SELECT created_by FROM work_items WHERE id = ?", root);
    expect(await p.sql("SELECT owner_id FROM oplog WHERE entity_id = ? ORDER BY seq DESC LIMIT 1", commentId)).toEqual([
      { owner_id: creator },
    ]);
    expect(await p.sql("SELECT user_id, project_id FROM votes WHERE work_item_id = ?", root)).toEqual([
      { user_id: p.member.id, project_id: p.targetId },
    ]);
    expect(await p.sql("SELECT project_id, severity, backlog_order FROM agile_items WHERE id = ?", root)).toEqual([
      { project_id: p.targetId, severity: "critical", backlog_order: null },
    ]);
    expect((await p.sql("SELECT project_id FROM agile_changes WHERE work_item_id = ?", root))[0]).toEqual({
      project_id: p.targetId,
    });
    // Other work stays where it was.
    expect((await p.sql("SELECT project_id FROM work_items WHERE id = ?", other))[0]!.project_id).toBe(p.projectId);

    // Someone in the source only is told the work is gone, and hears nothing of the target.
    const forSourceOnly = result.ops.filter((o) => o.audience.has(p.member2.id)).map((o) => o.op);
    expect(forSourceOnly.filter((o) => o.type === "delete").map((o) => o.entityId)).toEqual([child, root]);
    expect(forSourceOnly.some((o) => o.projectId === p.targetId)).toBe(false);
    const created = result.ops.filter((o) => o.op.type === "create" && o.op.entity === "work_item");
    expect(created.every((o) => o.op.projectId === p.targetId && o.audience.has(p.member.id))).toBe(true);
  });

  it("never reuses a number, in the project it leaves or the one it joins", async () => {
    const p = await setup();
    const deleted = uuid();
    expectCommitted(
      await p.run(p.member, op("work_item", "create", deleted, { project_id: p.targetId, name: "Gone" }))
    );
    expectCommitted(await p.run(p.member, op("work_item", "delete", deleted)));
    const { itemId: moved } = await p.createItem(p.member);
    expectCommitted(await p.transfer(p.member, moved));
    const { itemId: next } = await p.createItem(p.member);
    // Beta's 1 was deleted and Alpha's 1 moved away.
    expect(await p.sql("SELECT id, sequence_id FROM work_items WHERE id IN (?, ?)", moved, next)).toEqual(
      expect.arrayContaining([
        { id: moved, sequence_id: 2 },
        { id: next, sequence_id: 2 },
      ])
    );
  });

  it("keeps a work item's description history", async () => {
    const p = await setup();
    const { itemId } = await p.createItem(p.member, { description_html: "<p>one</p>" });
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { description_html: "<p>two</p>" })));
    expectCommitted(await p.transfer(p.member, itemId));
    expect(await p.sql("SELECT count(*) AS n FROM description_versions WHERE work_item_id = ?", itemId)).toEqual([
      { n: 2 },
    ]);
  });

  it("needs a project admin of both projects, and another project", async () => {
    const p = await setup();
    const { itemId } = await p.createItem(p.member);
    expectRejected(await p.transfer(p.member2, itemId), 403, "transfer_needs_admin");
    expectRejected(await p.transfer(p.member, itemId, p.projectId), 400, "transfer_same_project");
    expectRejected(await p.transfer(p.member, itemId, uuid()), 404, "project_not_found");
    expectRejected(
      await p.run(p.member, op("work_item", "update", itemId, { project_id: p.targetId, name: "Renamed" })),
      400,
      "invalid_field"
    );
    expect((await p.sql("SELECT project_id FROM work_items WHERE id = ?", itemId))[0]!.project_id).toBe(p.projectId);
  });

  it("refuses work with logged time or an archived sub-item", async () => {
    const p = await setup();
    const { itemId: timed } = await p.createItem(p.member);
    // Time logged before time tracking was removed; moving would delete it.
    await p.sql(
      `INSERT INTO time_entries (id, project_id, work_item_id, user_id, spent_on, duration_minutes, note, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, '2026-01-05', 30, '', ?, 1, 1)`,
      uuid(),
      p.projectId,
      timed,
      p.member.id,
      p.member.id
    );
    expectRejected(await p.transfer(p.member, timed), 400, "transfer_has_time");

    const { itemId: parent } = await p.createItem(p.member);
    const { itemId: child } = await p.createItem(p.member, { parent_id: parent });
    expectCommitted(await p.run(p.member, op("work_item", "update", child, { archived_at: 1 })));
    expectRejected(await p.transfer(p.member, parent), 400, "transfer_archived_descendants");
  });

  it("copies planning properties to the target, refusing a conflicting one", async () => {
    const p = await setup();
    const configure = (projectId: string, lanes: unknown) =>
      p.run(p.member, op("agile_config", "create", uuid(), { project_id: projectId, version: 0, lanes }));
    expectCommitted(await configure(p.projectId, [{ id: "ops", name: "Ops" }]));
    const { itemId } = await p.createItem(p.member);
    expectCommitted(await p.transfer(p.member, itemId));
    const [config] = await p.sql("SELECT lanes FROM agile_configs WHERE project_id = ?", p.targetId);
    expect(JSON.parse(String(config!.lanes))).toEqual([{ id: "ops", name: "Ops" }]);

    // Same id, another meaning: the two projects must be aligned first.
    expectCommitted(
      await p.run(
        p.member,
        op(
          "agile_config",
          "update",
          String((await p.sql("SELECT id FROM agile_configs WHERE project_id = ?", p.projectId))[0]!.id),
          {
            version: 1,
            lanes: [{ id: "ops", name: "Operations" }],
          }
        )
      )
    );
    const { itemId: second } = await p.createItem(p.member);
    expectRejected(await p.transfer(p.member, second), 400, "transfer_schema_conflict");
  });
});
