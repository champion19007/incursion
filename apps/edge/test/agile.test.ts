// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// The agile configuration and custom project roles.

import { describe, expect, it } from "vitest";
import type { TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const ALL = [
  "view_work",
  "create_work",
  "edit_work",
  "delete_work",
  "comment",
  "vote",
  "plan_sprints",
  "manage_wiki",
  "view_reports",
  "export",
  "configure",
];

/** Saves the configuration as `actor`, against the stored version. */
const configure = async (p: TProject, actor: TTestUser, fields: Record<string, unknown>) => {
  const [stored] = await p.sql("SELECT id, version FROM agile_configs WHERE project_id = ?", p.projectId);
  const version = Number(stored?.version ?? 0);
  return stored
    ? p.run(actor, op("agile_config", "update", String(stored.id), { version, ...fields }))
    : p.run(actor, op("agile_config", "create", uuid(), { project_id: p.projectId, version, ...fields }));
};

/** Puts member2 (a project member) in a role with these permissions. */
const giveRole = async (p: TProject, permissions: string[]) =>
  expectCommitted(
    await configure(p, p.member, {
      roles: [{ id: "limited", name: "Limited", permissions, members: [p.member2.id] }],
    })
  );

const without = (...capabilities: string[]) => ALL.filter((c) => !capabilities.includes(c));

describe("agile configuration", () => {
  it("only project admins change it; members and guests do not", async () => {
    const p = await setupProject();
    expectRejected(await configure(p, p.member2, { lanes: [] }), 403, "project_admin_required");
    expectRejected(await configure(p, p.guest, { lanes: [] }), 403, "member_required");
    expectRejected(await configure(p, p.outsider, { lanes: [] }), 403, "not_a_project_member");
    const saved = expectCommitted(await configure(p, p.member, { lanes: [{ id: "ops", name: "Operations" }] }));
    expect(saved.ops[0]!.op.fields).toMatchObject({ version: 1 });
  });

  it("refuses two swimlanes with one name, but not ones stored that way before", async () => {
    const p = await setupProject();
    const ops = { id: "ops", name: "Ops" };
    expectCommitted(await configure(p, p.member, { lanes: [ops] }));
    expectRejected(await configure(p, p.member, { lanes: [ops, { id: "two", name: " ops" }] }), 400, "invalid_field");
    await p.sql("UPDATE agile_configs SET lanes = ?", JSON.stringify([ops, { id: "two", name: "Ops" }]));
    const more = [ops, { id: "two", name: "Ops" }, { id: "web", name: "Web" }];
    expectCommitted(await configure(p, p.member, { lanes: more }));
  });

  it("refuses a change made against an older version", async () => {
    const p = await setupProject();
    expectCommitted(await configure(p, p.member, { lanes: [] }));
    const [stored] = await p.sql("SELECT id FROM agile_configs");
    const id = String(stored!.id);
    expectRejected(
      await p.run(p.member, op("agile_config", "update", id, { version: 0, lanes: [] })),
      409,
      "configuration_changed"
    );
    // A second configuration for the same project is also a stale change.
    expectRejected(
      await p.run(p.member, op("agile_config", "create", uuid(), { project_id: p.projectId, version: 0 })),
      409,
      "configuration_changed"
    );
    expectCommitted(await p.run(p.member, op("agile_config", "update", id, { version: 1, lanes: [] })));
    expectRejected(await p.run(p.member, op("agile_config", "delete", id)), 400, "configuration_not_deletable");
  });

  it("keeps existing identifiers, and custom fields keep their type and options", async () => {
    const p = await setupProject();
    const field = { id: "size", name: "Size", type: "select", options: ["S", "M"] };
    expectCommitted(
      await configure(p, p.member, {
        lanes: [{ id: "ops", name: "Ops" }],
        custom_fields: [field],
        severities: [{ id: "minor", name: "Minor" }],
      })
    );
    expectRejected(await configure(p, p.member, { lanes: [] }), 400, "invalid_field");
    expectRejected(await configure(p, p.member, { severities: [] }), 400, "invalid_field");
    expectRejected(
      await configure(p, p.member, { custom_fields: [{ ...field, type: "text", options: undefined }] }),
      400,
      "invalid_field"
    );
    expectRejected(
      await configure(p, p.member, { custom_fields: [{ ...field, options: ["S"] }] }),
      400,
      "invalid_field"
    );
    expectCommitted(
      await configure(p, p.member, {
        lanes: [
          { id: "ops", name: "Operations" },
          { id: "web", name: "Web" },
        ],
        custom_fields: [{ ...field, options: ["S", "M", "L"] }],
      })
    );
  });

  it("checks options, priorities, workflows and WIP limits", async () => {
    const p = await setupProject();
    const [state] = await p.sql("SELECT id FROM states WHERE project_id = ? LIMIT 1", p.projectId);
    const stateId = String(state!.id);
    for (const fields of [
      { lanes: [{ id: "Ops", name: "Ops" }] },
      { lanes: [{ id: "ops", name: "" }] },
      {
        lanes: [
          { id: "a", name: "A" },
          { id: "a", name: "B" },
        ],
      },
      { priorities: [{ id: "p1", name: "First", level: "huge" }] },
      { custom_fields: [{ id: "x", name: "X", type: "select", options: [] }] },
      { custom_fields: [{ id: "x", name: "X", type: "text", options: ["a"] }] },
      { workflows: { story: [uuid()] } },
      { workflows: { saga: [stateId] } },
      { wip_limits: { [uuid()]: 3 } },
      { wip_limits: { [stateId]: 0 } },
      { wip_limits: { [`nolane:${stateId}`]: 3 } },
    ]) {
      expectRejected(await configure(p, p.member, fields), 400, "invalid_field");
    }
    expectCommitted(
      await configure(p, p.member, {
        lanes: [{ id: "ops", name: "Ops" }],
        priorities: [{ id: "p1", name: "First", level: "urgent" }],
        workflows: { story: [stateId] },
        wip_limits: { [stateId]: 5, [`ops:${stateId}`]: 2, [`_unassigned:${stateId}`]: 1 },
      })
    );
  });

  it("roles: supported permissions with viewing, active members only, one role each", async () => {
    const p = await setupProject();
    const role = (fields: Record<string, unknown>) => ({
      id: "dev",
      name: "Developer",
      permissions: ALL,
      members: [],
      ...fields,
    });
    for (const roles of [
      [role({ permissions: ["view_work", "fly"] })],
      [role({ permissions: ["edit_work"] })],
      // Admins and guests keep their own access and cannot be given a role.
      [role({ members: [p.member.id] })],
      [role({ members: [p.guest.id] })],
      [role({ members: [p.outsider.id] })],
      [role({ members: [p.member2.id] }), role({ id: "qa", members: [p.member2.id] })],
      [role({}), role({})],
    ]) {
      expectRejected(await configure(p, p.member, { roles }), 400, "invalid_field");
    }
    const saved = expectCommitted(
      await configure(p, p.member, {
        roles: [role({ permissions: ["edit_work", "view_work", "edit_work"], members: [p.member2.id] })],
      })
    );
    expect(JSON.parse(String(saved.ops[0]!.op.fields.roles))).toEqual([
      { id: "dev", name: "Developer", permissions: ["edit_work", "view_work"], members: [p.member2.id] },
    ]);
  });

  it("project admins and members see it; guests and outsiders do not", async () => {
    const p = await setupProject();
    expectCommitted(await configure(p, p.member, { lanes: [] }));
    for (const [user, count] of [
      [p.member2, 1],
      [p.guest, 0],
      [p.outsider, 0],
    ] as const) {
      const snapshot = await p.snapshot(user);
      if (!snapshot.ok) throw new Error("snapshot failed");
      expect(snapshot.value.entities.agile_config ?? []).toHaveLength(count);
    }
  });
});

describe("custom project roles", () => {
  it("a role without create_work cannot create work items, but may edit them", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await giveRole(p, without("create_work"));
    expectRejected((await p.createItem(p.member2)).result, 403, "role_forbids_create_work");
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { name: "Renamed" })));
  });

  it("a role without edit_work cannot change work or goals", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await giveRole(p, without("edit_work"));
    expectRejected(
      await p.run(p.member2, op("work_item", "update", itemId, { name: "x" })),
      403,
      "role_forbids_edit_work"
    );
    expectRejected(
      await p.run(p.member2, op("goal", "create", uuid(), { project_id: p.projectId, title: "Grow" })),
      403,
      "role_forbids_edit_work"
    );
  });

  it("a role without delete_work cannot delete", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member2);
    await giveRole(p, without("delete_work"));
    expectRejected(await p.run(p.member2, op("work_item", "delete", itemId)), 403, "role_forbids_delete_work");
  });

  it("a role without comment cannot comment", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await giveRole(p, without("comment"));
    expectRejected(
      await p.run(p.member2, op("comment", "create", uuid(), { work_item_id: itemId, body_html: "<p>Hi</p>" })),
      403,
      "role_forbids_comment"
    );
  });

  it("a role without plan_sprints cannot change cycles or move work into them", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const cycleId = uuid();
    expectCommitted(
      await p.run(p.member, op("cycle", "create", cycleId, { project_id: p.projectId, name: "Sprint 1" }))
    );
    await giveRole(p, without("plan_sprints"));
    expectRejected(
      await p.run(p.member2, op("cycle", "create", uuid(), { project_id: p.projectId, name: "Sprint 2" })),
      403,
      "role_forbids_plan_sprints"
    );
    expectRejected(
      await p.run(p.member2, op("work_item", "update", itemId, { cycle_id: cycleId })),
      403,
      "role_forbids_plan_sprints"
    );
    // Other edits are still allowed.
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { priority: "high" })));
  });

  it("a role without configure cannot change project settings, even leaving the project", async () => {
    const p = await setupProject();
    await giveRole(p, without("configure"));
    const [membership] = await p.sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      p.projectId,
      p.member2.id
    );
    expectRejected(
      await p.run(p.member2, op("project_member", "delete", String(membership!.id))),
      403,
      "role_forbids_configure"
    );
  });

  it("admins, guests and members in no role are not limited", async () => {
    const p = await setupProject();
    // A role that grants only viewing, for member2.
    await giveRole(p, ["view_work"]);
    expectCommitted((await p.createItem(p.member)).result);
    // Guests may not create work at all; no role is involved.
    expectRejected((await p.createItem(p.guest)).result, 403, "member_required");
    const other = await p.createItem(p.member2);
    expectRejected(other.result, 403, "role_forbids_create_work");
    // Once member2 leaves the role, the usual rules apply again.
    expectCommitted(await configure(p, p.member, { roles: [] }));
    expectCommitted((await p.createItem(p.member2)).result);
  });

  it("a role holder made guest falls under the guest rules, not the role", async () => {
    const p = await setupProject();
    await giveRole(p, ALL);
    const [membership] = await p.sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      p.projectId,
      p.member2.id
    );
    expectCommitted(await p.run(p.member, op("project_member", "update", String(membership!.id), { role: 5 })));
    expectRejected((await p.createItem(p.member2)).result, 403, "member_required");
  });
});
