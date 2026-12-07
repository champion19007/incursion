// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Agile work items, history and votes (Phase 4): Django's rules from app/serializers/agile.py
// (AgileItemInput, validate_attributes) and app/views/agile.py, one test per rule.

import { describe, expect, it } from "vitest";
import type { TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const configure = async (p: TProject, fields: Record<string, unknown>) => {
  const [stored] = await p.sql("SELECT id, version FROM agile_configs WHERE project_id = ?", p.projectId);
  return expectCommitted(
    stored
      ? await p.run(
          p.member,
          op("agile_config", "update", String(stored.id), { version: Number(stored.version), ...fields })
        )
      : await p.run(p.member, op("agile_config", "create", uuid(), { project_id: p.projectId, version: 0, ...fields }))
  );
};

/** Saves agile details for a work item, against its stored version. */
const save = async (p: TProject, actor: TTestUser, itemId: string, fields: Record<string, unknown>) => {
  const [row] = await p.sql("SELECT version FROM agile_items WHERE id = ?", itemId);
  const version = Number(row?.version ?? 0);
  return p.run(actor, op("agile_item", row ? "update" : "create", itemId, { version, ...fields }));
};

describe("agile work items", () => {
  it("project admins and members change any work item's details; guests and outsiders do not", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const first = expectCommitted(await save(p, p.member2, itemId, { severity: "critical", blocked_note: "Waiting" }));
    expect(first.ops[0]!.op.fields).toMatchObject({ kind: "story", severity: "critical", version: 1 });
    expectRejected(await save(p, p.guest, itemId, { severity: "minor" }), 403, "member_required");
    expectRejected(await save(p, p.outsider, itemId, { severity: "minor" }), 403, "not_a_project_member");
    expectRejected(await p.run(p.member, op("agile_item", "delete", itemId)), 400, "agile_item_not_deletable");
  });

  it("each change names the version it was made against, and is recorded in the history", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectCommitted(await save(p, p.member, itemId, { severity: "important" }));
    expectRejected(
      await p.run(p.member2, op("agile_item", "update", itemId, { version: 0, severity: "minor" })),
      409,
      "agile_item_changed"
    );
    expectRejected(
      await p.run(p.member2, op("agile_item", "update", itemId, { severity: "minor" })),
      400,
      "invalid_field"
    );
    const second = expectCommitted(await save(p, p.member2, itemId, { severity: "minor", is_iocaine: true }));
    // The change and its history row arrive together.
    expect(second.ops.map((o) => o.op.entity)).toEqual(["agile_item", "agile_change"]);
    const history = await p.sql("SELECT version, changes, created_by FROM agile_changes ORDER BY version");
    expect(history.map((h) => [h.version, JSON.parse(String(h.changes))])).toEqual([
      [1, { severity: { before: "normal", after: "important" } }],
      [2, { severity: { before: "important", after: "minor" }, is_iocaine: { before: false, after: true } }],
    ]);
    expect(history[1]!.created_by).toBe(p.member2.id);
    expectRejected(await p.run(p.member, op("agile_change", "create", uuid(), {})), 403, "server_only");
  });

  it("members archive and restore work; the server sets the time and records it in the history", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    // A guest cannot see someone else's work item, so cannot archive it.
    expectRejected(
      await p.run(p.guest, op("work_item", "update", itemId, { archived_at: 1 })),
      404,
      "work_item_not_found"
    );
    const archived = expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { archived_at: 1 })));
    expect(archived.ops.map((o) => o.op.entity)).toEqual(["work_item", "agile_change"]);
    // The client's value is ignored: the stored time is the server's.
    const [stored] = await p.sql("SELECT archived_at FROM work_items WHERE id = ?", itemId);
    expect(Number(stored!.archived_at)).toBeGreaterThan(1_600_000_000);

    // Archiving twice records nothing more.
    const again = expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { archived_at: 1 })));
    expect(again.ops.map((o) => o.op.entity)).toEqual(["work_item"]);

    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { archived_at: null })));
    expect((await p.sql("SELECT archived_at FROM work_items WHERE id = ?", itemId))[0]!.archived_at).toBeNull();
    const history = await p.sql(
      "SELECT changes FROM agile_changes WHERE work_item_id = ? ORDER BY created_at, rowid",
      itemId
    );
    expect(history.map((h) => JSON.parse(String(h.changes)))).toEqual([
      { archived: { before: false, after: true } },
      { archived: { before: true, after: false } },
    ]);
  });

  it("archived work is left out of the report totals", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await p.createItem(p.member);
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { archived_at: 1 })));
    const counted = await p.sql(
      "SELECT count(*) AS n FROM work_items WHERE project_id = ? AND archived_at IS NULL",
      p.projectId
    );
    expect(counted[0]!.n).toBe(1);
  });

  it("reordering needs no version, keeps it, and writes no history", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const created = expectCommitted(await p.run(p.member2, op("agile_item", "create", itemId, { backlog_order: 5 })));
    expect(created.ops).toHaveLength(1);
    expect(created.ops[0]!.op.fields).toMatchObject({ version: 0, kind: "story", backlog_order: 5 });
    expectCommitted(await p.run(p.member2, op("agile_item", "update", itemId, { kanban_order: 1.5 })));
    expect(await p.sql("SELECT version FROM agile_items")).toEqual([{ version: 0 }]);
    expect(await p.sql("SELECT count(*) AS n FROM agile_changes")).toEqual([{ n: 0 }]);
  });

  it("values must be configured: types, severities, priorities, swimlanes", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    for (const fields of [
      { issue_type: "bug" },
      { severity: "blocker" },
      { priority: "p1" },
      { lane: "ops" },
      { kind: "saga" },
    ]) {
      expectRejected(await save(p, p.member, itemId, fields), 400, "invalid_field");
    }
    await configure(p, {
      issue_types: [{ id: "bug", name: "Bug" }],
      severities: [{ id: "blocker", name: "Blocker" }],
      priorities: [{ id: "p1", name: "Top", level: "urgent" }],
      lanes: [{ id: "ops", name: "Ops" }],
    });
    expectCommitted(
      await save(p, p.member, itemId, { issue_type: "bug", severity: "blocker", priority: "p1", lane: "ops" })
    );
  });

  it("a named priority sets the work item's own priority", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await configure(p, { priorities: [{ id: "p1", name: "Top", level: "urgent" }] });
    const result = expectCommitted(await save(p, p.member2, itemId, { priority: "p1" }));
    expect(result.ops.map((o) => [o.op.entity, o.op.fields.priority])).toContainEqual(["work_item", "urgent"]);
    expect(await p.sql("SELECT priority FROM work_items WHERE id = ?", itemId)).toEqual([{ priority: "urgent" }]);
  });

  it("points per estimation role: configured roles, 0-10000, two decimal places, or unknown", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await configure(p, {
      estimation_roles: [
        { id: "dev", name: "Development" },
        { id: "ux", name: "Design" },
      ],
    });
    for (const role_points of [{ qa: 1 }, { dev: 10001 }, { dev: "1.234" }, { dev: -1 }, { dev: true }]) {
      expectRejected(await save(p, p.member, itemId, { role_points }), 400, "invalid_field");
    }
    const saved = expectCommitted(await save(p, p.member, itemId, { role_points: { dev: 3.5, ux: null } }));
    expect(JSON.parse(String(saved.ops[0]!.op.fields.role_points))).toEqual({ dev: "3.5", ux: null });
  });

  it("custom values fit their property: choice, number, date, link, checkbox, text", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await configure(p, {
      custom_fields: [
        { id: "size", name: "Size", type: "select", options: ["S", "M"] },
        { id: "cost", name: "Cost", type: "number" },
        { id: "due", name: "Due", type: "date" },
        { id: "spec", name: "Spec", type: "url" },
        { id: "ok", name: "OK", type: "checkbox" },
        { id: "note", name: "Note", type: "text" },
      ],
    });
    for (const attributes of [
      { other: "x" },
      { size: "XL" },
      { cost: "lots" },
      { cost: 2e12 },
      { due: "tomorrow" },
      { spec: "javascript:alert(1)" },
      { ok: "yes" },
      { note: "x".repeat(1001) },
    ]) {
      expectRejected(await save(p, p.member, itemId, { attributes }), 400, "invalid_field");
    }
    expectCommitted(
      await save(p, p.member, itemId, {
        attributes: { size: "M", cost: 12.5, due: "2026-12-01", spec: "https://example.com/x", ok: true, note: null },
      })
    );
  });

  it("stories and epics are top level: their parent is cleared", async () => {
    const p = await setupProject();
    const { itemId: parentId } = await p.createItem(p.member);
    const { itemId } = await p.createItem(p.member, { parent_id: parentId });
    const result = expectCommitted(await save(p, p.member2, itemId, { kind: "epic" }));
    expect(result.ops.map((o) => o.op.entity)).toEqual(["agile_item", "work_item", "agile_change"]);
    expect(await p.sql("SELECT parent_id FROM work_items WHERE id = ?", itemId)).toEqual([{ parent_id: null }]);
  });

  it("epics: links go to epics only, an epic has none, and an epic with work cannot change kind", async () => {
    const p = await setupProject();
    const { itemId: epicId } = await p.createItem(p.member);
    const { itemId: storyId } = await p.createItem(p.member);
    const { itemId: otherId } = await p.createItem(p.member);
    expectRejected(await save(p, p.member, storyId, { epic_ids: [otherId] }), 400, "invalid_field");
    expectCommitted(await save(p, p.member, epicId, { kind: "epic" }));
    expectRejected(await save(p, p.member, epicId, { epic_ids: [epicId] }), 400, "invalid_field");
    expectCommitted(await save(p, p.member, storyId, { epic_ids: [epicId] }));
    expectRejected(await save(p, p.member, otherId, { kind: "epic", epic_ids: [epicId] }), 400, "invalid_field");
    expectRejected(await save(p, p.member, epicId, { kind: "story" }), 400, "epic_has_items");
    // Deleting the epic's work item takes the story out of it.
    expectCommitted(await p.run(p.member, op("work_item", "delete", epicId)));
    expect(await p.sql("SELECT epic_ids FROM agile_items WHERE id = ?", storyId)).toEqual([{ epic_ids: "[]" }]);
  });

  it("roles: changing details needs edit work; reordering needs plan sprints", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const role = (permissions: string[]) =>
      configure(p, {
        roles: [{ id: "r", name: "R", permissions: ["view_work", ...permissions], members: [p.member2.id] }],
      });
    await role(["edit_work"]);
    expectRejected(
      await p.run(p.member2, op("agile_item", "create", itemId, { backlog_order: 1 })),
      403,
      "role_forbids_plan_sprints"
    );
    expectCommitted(await save(p, p.member2, itemId, { severity: "minor" }));
    await role(["plan_sprints"]);
    expectRejected(await save(p, p.member2, itemId, { severity: "important" }), 403, "role_forbids_edit_work");
    expectCommitted(await p.run(p.member2, op("agile_item", "update", itemId, { backlog_order: 2 })));
  });

  it("guests and outsiders see no agile details, history or votes", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectCommitted(await save(p, p.member, itemId, { severity: "minor" }));
    expectCommitted(await p.run(p.member2, op("vote", "create", uuid(), { work_item_id: itemId })));
    for (const [user, count] of [
      [p.member2, 1],
      [p.guest, 0],
      [p.outsider, 0],
    ] as const) {
      const snapshot = await p.snapshot(user);
      if (!snapshot.ok) throw new Error("snapshot failed");
      const { agile_item = [], agile_change = [], vote = [] } = snapshot.value.entities;
      expect([agile_item.length, agile_change.length, vote.length]).toEqual([count, count, count]);
    }
  });
});

describe("votes", () => {
  it("one per person and work item; people remove only their own", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const voteId = uuid();
    expectCommitted(await p.run(p.member2, op("vote", "create", voteId, { work_item_id: itemId })));
    expectRejected(
      await p.run(p.member2, op("vote", "create", uuid(), { work_item_id: itemId })),
      409,
      "already_voted"
    );
    expectRejected(await p.run(p.member, op("vote", "delete", voteId)), 404, "vote_not_found");
    expectRejected(
      await p.run(p.guest, op("vote", "create", uuid(), { work_item_id: itemId })),
      403,
      "member_required"
    );
    expectCommitted(await p.run(p.member, op("vote", "create", uuid(), { work_item_id: itemId })));
    expectCommitted(await p.run(p.member2, op("vote", "delete", voteId)));
    // Deleting the work item removes its votes, details and history.
    expectCommitted(await save(p, p.member, itemId, { severity: "minor" }));
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId)));
    for (const table of ["votes", "agile_items", "agile_changes"]) {
      expect(await p.sql(`SELECT count(*) AS n FROM ${table}`)).toEqual([{ n: 0 }]);
    }
  });

  it("a role without vote cannot vote", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await configure(p, {
      roles: [{ id: "r", name: "R", permissions: ["view_work", "edit_work"], members: [p.member2.id] }],
    });
    expectRejected(
      await p.run(p.member2, op("vote", "create", uuid(), { work_item_id: itemId })),
      403,
      "role_forbids_vote"
    );
  });
});
