// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What a project's settings do: its lead, who new work goes to, auto-close and auto-archive
// (workspace-do.ts tidyProjects), and two automation details people run into.

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const DAY = 86_400;
const setup = async () => {
  const p = await setupProject();
  const states = await p.sql("SELECT id, state_group FROM states WHERE project_id = ?", p.projectId);
  const state = (group: string) => String(states.find((s) => s.state_group === group)!.id);
  const settings = (fields: Record<string, unknown>) => p.run(p.member, op("project", "update", p.projectId, fields));
  const item = async (id: string) =>
    (await p.sql("SELECT state_id, archived_at, assignee_ids, updated_at FROM work_items WHERE id = ?", id))[0]!;
  const age = (id: string, days: number) =>
    p.sql("UPDATE work_items SET updated_at = ? WHERE id = ?", Math.floor(Date.now() / 1000) - days * DAY, id);
  const tidy = () => runInDurableObject(p.stub, (instance) => instance.tidyProjects());
  return { ...p, state, settings, item, age, tidy };
};

describe("project lead and default assignee", () => {
  it("takes members of the project only", async () => {
    const p = await setup();
    expectCommitted(await p.settings({ project_lead: p.member2.id, default_assignee: p.member2.id }));
    expectRejected(await p.settings({ project_lead: p.outsider.id }), 400, "invalid_field");
    expectRejected(await p.settings({ default_assignee: p.outsider.id }), 400, "invalid_field");
    expectCommitted(await p.settings({ project_lead: null }));
  });

  it("gives new work to the default assignee when nobody is picked", async () => {
    const p = await setup();
    expectCommitted(await p.settings({ default_assignee: p.member2.id }));
    const nobody = await p.createItem(p.member, { assignee_ids: [] });
    const picked = await p.createItem(p.member, { assignee_ids: [p.member.id] });
    expect((await p.item(nobody.itemId)).assignee_ids).toBe(JSON.stringify([p.member2.id]));
    expect((await p.item(picked.itemId)).assignee_ids).toBe(JSON.stringify([p.member.id]));
    // Once they leave the project, new work stays unassigned.
    const [membership] = await p.sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      p.projectId,
      p.member2.id
    );
    expectCommitted(await p.run(p.member, op("project_member", "delete", String(membership!.id))));
    const after = await p.createItem(p.member);
    expect(after.result.kind).toBe("committed");
    expect((await p.item(after.itemId)).assignee_ids).toBe("[]");
  });

  it("adds the lead picked for a new project to it", async () => {
    const p = await setup();
    const id = uuid();
    const fields = { name: "Beta", identifier: "BET", project_lead: p.outsider.id };
    expectCommitted(await p.run(p.member, op("project", "create", id, fields)));
    const members = await p.sql("SELECT user_id, role FROM project_members WHERE project_id = ?", id);
    expect(members).toHaveLength(2);
    expect(members).toContainEqual({ user_id: p.outsider.id, role: 20 });
    // Leading it yourself adds you once.
    const own = { name: "Gamma", identifier: "GAM", project_lead: p.member.id };
    const ownId = uuid();
    expectCommitted(await p.run(p.member, op("project", "create", ownId, own)));
    expect(await p.sql("SELECT user_id FROM project_members WHERE project_id = ?", ownId)).toHaveLength(1);
  });
});

describe("auto-close and auto-archive", () => {
  it("does nothing until switched on", async () => {
    const p = await setup();
    const { itemId } = await p.createItem(p.member);
    await p.age(itemId, 400);
    expect(await p.tidy()).toBe(0);
  });

  it("closes work nobody touched, and archives it only after the archive time has passed too", async () => {
    const p = await setup();
    const old = await p.createItem(p.member);
    const fresh = await p.createItem(p.member);
    await p.age(old.itemId, 40);
    expectCommitted(await p.settings({ close_in: 1, archive_in: 1 }));
    expect(await p.tidy()).toBe(1);
    expect(await p.item(old.itemId)).toMatchObject({ state_id: p.state("cancelled"), archived_at: null });
    expect((await p.item(fresh.itemId)).state_id).toBe(p.defaultStateId);
    expect(await p.tidy()).toBe(0);
    await p.age(old.itemId, 31);
    expect(await p.tidy()).toBe(1);
    expect((await p.item(old.itemId)).archived_at).toEqual(expect.any(Number));
  });

  it("closes to the chosen state, which must be a closed one", async () => {
    const p = await setup();
    expectRejected(await p.settings({ close_in: 1, close_state: p.state("started") }), 400, "invalid_field");
    expectCommitted(await p.settings({ close_in: 1, close_state: p.state("completed") }));
    const { itemId } = await p.createItem(p.member);
    await p.age(itemId, 40);
    await p.tidy();
    expect((await p.item(itemId)).state_id).toBe(p.state("completed"));
  });

  it("leaves work in a running cycle alone", async () => {
    const p = await setup();
    const cycle = uuid();
    const dates = { start_date: "2020-01-01", end_date: "2999-01-01" };
    expectCommitted(
      await p.run(p.member, op("cycle", "create", cycle, { project_id: p.projectId, name: "Now", ...dates }))
    );
    const { itemId } = await p.createItem(p.member, { cycle_id: cycle });
    await p.age(itemId, 400);
    expectCommitted(await p.settings({ close_in: 1 }));
    expect(await p.tidy()).toBe(0);
  });
});

describe("automation rules", () => {
  const rule = (projectId: string, trigger: object, conditions: object[], actions: object[]) =>
    op("automation_rule", "create", uuid(), {
      project_id: projectId,
      name: "Rule",
      enabled: 1,
      trigger: JSON.stringify(trigger),
      conditions: JSON.stringify(conditions),
      actions: JSON.stringify(actions),
    });

  it("runs 'added to a cycle' for work created in the cycle", async () => {
    const p = await setup();
    const cycle = uuid();
    expectCommitted(await p.run(p.member, op("cycle", "create", cycle, { project_id: p.projectId, name: "One" })));
    const urgent = [{ action: "set_field", field: "priority", value: "urgent" }];
    expectCommitted(await p.run(p.member, rule(p.projectId, { event: "cycle_assigned" }, [], urgent)));
    const inside = await p.createItem(p.member, { cycle_id: cycle });
    const outside = await p.createItem(p.member);
    const priority = async (id: string) =>
      (await p.sql("SELECT priority FROM work_items WHERE id = ?", id))[0]!.priority;
    expect(await priority(inside.itemId)).toBe("urgent");
    expect(await priority(outside.itemId)).toBe("none");
  });

  it("closes the parent when the sub-items left are cancelled", async () => {
    const p = await setup();
    const { itemId: parent } = await p.createItem(p.member);
    const { itemId: done } = await p.createItem(p.member, { parent_id: parent });
    await p.createItem(p.member, { parent_id: parent, state_id: p.state("cancelled") });
    const trigger = { event: "state_changed", to_state_group: "completed" };
    const close = [{ action: "set_parent_state", state_group: "completed" }];
    expectCommitted(await p.run(p.member, rule(p.projectId, trigger, [{ condition: "all_siblings_done" }], close)));
    expectCommitted(await p.run(p.member, op("work_item", "update", done, { state_id: p.state("completed") })));
    expect((await p.item(parent)).state_id).toBe(p.state("completed"));
  });
});
