// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

/* oxlint-disable no-await-in-loop -- operations must be committed in order */
// Goals, key results and ideas (Phase 4): Django's rules from app/views/planning.py and
// goal_metric.py, one test per rule.

import { describe, expect, it } from "vitest";
import type { TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const addGoal = async (p: TProject, actor: TTestUser, fields: Record<string, unknown> = {}) => {
  const goalId = uuid();
  const result = await p.run(
    actor,
    op("goal", "create", goalId, { project_id: p.projectId, title: "Grow", ...fields })
  );
  return { goalId, result };
};

const addIdea = async (p: TProject, actor: TTestUser, fields: Record<string, unknown> = {}) => {
  const ideaId = uuid();
  const result = await p.run(actor, op("idea", "create", ideaId, { project_id: p.projectId, title: "Try", ...fields }));
  return { ideaId, result };
};

const addMetric = (p: TProject, actor: TTestUser, goalId: string, fields: Record<string, unknown> = {}) =>
  p.run(actor, op("goal_metric", "create", uuid(), { goal_id: goalId, name: "Users", target_value: 100, ...fields }));

const seen = async (p: TProject, user: TTestUser) => {
  const snapshot = await p.snapshot(user);
  if (!snapshot.ok) throw new Error("snapshot failed");
  const { goal = [], goal_metric = [], idea = [] } = snapshot.value.entities;
  return { goals: goal.length, metrics: goal_metric.length, ideas: idea.length };
};

describe("goals and ideas", () => {
  it("project admins and members add them; guests and outsiders do not", async () => {
    const p = await setupProject();
    expectCommitted((await addGoal(p, p.member)).result);
    expectCommitted((await addIdea(p, p.member2)).result);
    expectRejected((await addGoal(p, p.guest)).result, 403, "member_required");
    expectRejected((await addIdea(p, p.outsider)).result, 403, "not_a_project_member");
  });

  it("only the creator or a project admin changes or deletes one", async () => {
    const p = await setupProject();
    const { goalId } = await addGoal(p, p.member2);
    const { ideaId } = await addIdea(p, p.member2);
    const { goalId: adminGoal } = await addGoal(p, p.member);
    // member is the project admin.
    expectCommitted(await p.run(p.member, op("goal", "update", goalId, { status: "active" })));
    expectCommitted(await p.run(p.member, op("idea", "update", ideaId, { status: "exploring" })));
    expectRejected(
      await p.run(p.member2, op("goal", "update", adminGoal, { title: "Mine" })),
      403,
      "admin_or_creator_required"
    );
    expectRejected(await p.run(p.member2, op("goal", "delete", adminGoal)), 403, "admin_or_creator_required");
    expectCommitted(await p.run(p.member2, op("idea", "delete", ideaId)));
  });

  it("checks fields and that goals, ideas and work items belong to the project", async () => {
    const p = await setupProject();
    expectRejected((await addGoal(p, p.member, { status: "done" })).result, 400, "invalid_field");
    expectRejected((await addGoal(p, p.member, { title: "" })).result, 400, "invalid_field");
    expectRejected((await addGoal(p, p.member, { work_item_ids: [uuid()] })).result, 400, "invalid_field");
    expectRejected((await addIdea(p, p.member, { goal_id: uuid() })).result, 400, "invalid_field");
    const { itemId } = await p.createItem(p.member);
    const { goalId, result } = await addGoal(p, p.member, { work_item_ids: [itemId, itemId], target_date: null });
    expect(expectCommitted(result).ops[0]!.op.fields.work_item_ids).toBe(JSON.stringify([itemId]));
    expectCommitted((await addIdea(p, p.member, { goal_id: goalId })).result);
  });

  it("guests and outsiders never see goals, key results or ideas", async () => {
    const p = await setupProject();
    const { goalId } = await addGoal(p, p.member);
    expectCommitted(await addMetric(p, p.member, goalId));
    await addIdea(p, p.member2);
    expect(await seen(p, p.member2)).toEqual({ goals: 1, metrics: 1, ideas: 1 });
    expect(await seen(p, p.guest)).toEqual({ goals: 0, metrics: 0, ideas: 0 });
    expect(await seen(p, p.outsider)).toEqual({ goals: 0, metrics: 0, ideas: 0 });
  });
});

describe("converting an idea into a work item", () => {
  it("links the work item once and adds it to the idea's goal, even someone else's goal", async () => {
    const p = await setupProject();
    const { goalId } = await addGoal(p, p.member);
    const { ideaId } = await addIdea(p, p.member2, { goal_id: goalId });
    const { itemId } = await p.createItem(p.member2, { name: "Try" });
    const converted = expectCommitted(
      await p.run(p.member2, op("idea", "update", ideaId, { work_item_id: itemId, status: "accepted" }))
    );
    // The goal update comes from the server in the same commit.
    expect(converted.ops.map((o) => o.op.entity)).toEqual(["idea", "goal"]);
    const [goal] = await p.sql("SELECT work_item_ids FROM goals WHERE id = ?", goalId);
    expect(goal!.work_item_ids).toBe(JSON.stringify([itemId]));

    const { itemId: other } = await p.createItem(p.member2);
    expectRejected(
      await p.run(p.member2, op("idea", "update", ideaId, { work_item_id: other })),
      409,
      "already_converted"
    );
  });

  it("deleting the work item unlinks the idea and removes it from goals", async () => {
    const p = await setupProject();
    const { goalId } = await addGoal(p, p.member);
    const { ideaId } = await addIdea(p, p.member, { goal_id: goalId });
    const { itemId } = await p.createItem(p.member);
    expectCommitted(await p.run(p.member, op("idea", "update", ideaId, { work_item_id: itemId })));
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId)));
    expect(await p.sql("SELECT work_item_id FROM ideas")).toEqual([{ work_item_id: null }]);
    expect(await p.sql("SELECT work_item_ids FROM goals")).toEqual([{ work_item_ids: "[]" }]);
    // Deleting the goal deletes its key results and unlinks its ideas.
    expectCommitted(await addMetric(p, p.member, goalId));
    expectCommitted(await p.run(p.member, op("goal", "delete", goalId)));
    expect(await p.sql("SELECT count(*) AS n FROM goal_metrics")).toEqual([{ n: 0 }]);
    expect(await p.sql("SELECT goal_id FROM ideas")).toEqual([{ goal_id: null }]);
  });
});

describe("key results", () => {
  it("follow the goal's rule: its creator or a project admin", async () => {
    const p = await setupProject();
    const { goalId } = await addGoal(p, p.member);
    expectRejected(await addMetric(p, p.member2, goalId), 403, "admin_or_creator_required");
    expectRejected(await addMetric(p, p.guest, goalId), 403, "member_required");
    const created = expectCommitted(await addMetric(p, p.member, goalId, { start_value: "1.5", unit: "k" }));
    expect(created.ops[0]!.op.fields).toMatchObject({
      project_id: p.projectId,
      start_value: "1.5000",
      target_value: "100.0000",
      current_value: "0.0000",
    });
  });

  it("keep exact decimals, need a target that differs from the start, and stop at 20", async () => {
    const p = await setupProject();
    const { goalId } = await addGoal(p, p.member);
    expectRejected(await addMetric(p, p.member, goalId, { target_value: "0" }), 400, "invalid_field");
    expectRejected(await addMetric(p, p.member, goalId, { target_value: "1.23456" }), 400, "invalid_field");
    expectRejected(await addMetric(p, p.member, goalId, { target_value: "2e12" }), 400, "invalid_field");
    const exact = expectCommitted(await addMetric(p, p.member, goalId, { target_value: "999999999999.9999" }));
    expect(exact.ops[0]!.op.fields.target_value).toBe("999999999999.9999");
    for (let n = 1; n < 20; n++) expectCommitted(await addMetric(p, p.member, goalId));
    expectRejected(await addMetric(p, p.member, goalId), 400, "too_many_key_results");
  });

  it("are frozen while the goal is archived", async () => {
    const p = await setupProject();
    const { goalId } = await addGoal(p, p.member);
    expectCommitted(await p.run(p.member, op("goal", "update", goalId, { status: "archived" })));
    expectRejected(await addMetric(p, p.member, goalId), 400, "goal_archived");
  });
});
