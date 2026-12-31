// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { nextScheduledRun } from "../src/workspace/sync/automation";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import { callJson } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const at = (iso: string) => Date.parse(iso);

describe("automation rules and engine", () => {
  it("enforces permissions: only project admins manage rules, members see them, guests do not", async () => {
    const p = await setupProject();
    const ruleId = uuid();

    // Member cannot create
    expectRejected(
      await p.run(
        p.member2,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Member Rule",
          trigger: JSON.stringify({ event: "work_item_created" }),
        })
      ),
      403,
      "project_admin_required"
    );

    // Guest cannot create
    expectRejected(
      await p.run(
        p.guest,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Guest Rule",
        })
      ),
      403,
      "project_admin_required"
    );

    // Admin creates rule
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Admin Rule",
          trigger: JSON.stringify({ event: "work_item_created" }),
          conditions: JSON.stringify([]),
          actions: JSON.stringify([]),
        })
      )
    );

    // Member cannot update or delete
    expectRejected(
      await p.run(p.member2, op("automation_rule", "update", ruleId, { name: "Hacked Rule" })),
      403,
      "project_admin_required"
    );
    expectRejected(await p.run(p.member2, op("automation_rule", "delete", ruleId, {})), 403, "project_admin_required");

    // Snapshot visibility: admin and member see it; guest does not
    const adminSnap = await p.snapshot(p.member);
    if (!adminSnap.ok) throw new Error("snapshot failed");
    expect(adminSnap.value.entities.automation_rule.some((r) => r.id === ruleId)).toBe(true);

    const memberSnap = await p.snapshot(p.member2);
    if (!memberSnap.ok) throw new Error("snapshot failed");
    expect(memberSnap.value.entities.automation_rule.some((r) => r.id === ruleId)).toBe(true);

    const guestSnap = await p.snapshot(p.guest);
    if (!guestSnap.ok) throw new Error("snapshot failed");
    expect((guestSnap.value.entities.automation_rule ?? []).some((r) => r.id === ruleId)).toBe(false);

    // Admin deletes
    expectCommitted(await p.run(p.member, op("automation_rule", "delete", ruleId, {})));
    expect(await p.sql("SELECT id FROM automation_rules WHERE id = ?", ruleId)).toEqual([]);
  });

  it("proves end-to-end rule: moves parent to completed and adds comment when all sub-items completed", async () => {
    const p = await setupProject();

    // Query states for project
    const states = await p.sql("SELECT id, state_group FROM states WHERE project_id = ?", p.projectId);
    const completedState = states.find((s) => s.state_group === "completed");
    expect(completedState).toBeDefined();
    const completedStateId = String(completedState!.id);

    // Create parent work item
    const { itemId: parentId } = await p.createItem(p.member, { name: "Parent Epic" });

    // Create 2 children
    const { itemId: child1 } = await p.createItem(p.member, {
      name: "Child 1",
      parent_id: parentId,
    });
    const { itemId: child2 } = await p.createItem(p.member, {
      name: "Child 2",
      parent_id: parentId,
    });

    // Create automation rule:
    // When state_changed to completed state, if all_siblings_done, set_parent_state to completed & comment "All sub-items finished"
    const ruleId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Close parent when all sub-items done",
          enabled: 1,
          trigger: JSON.stringify({ event: "state_changed", to_state_group: "completed" }),
          conditions: JSON.stringify([{ condition: "all_siblings_done" }]),
          actions: JSON.stringify([
            { action: "set_parent_state", state_group: "completed" },
            { action: "add_comment", target: "parent", comment: "All sub-items finished" },
          ]),
        })
      )
    );

    // 1. Move child 1 to completed
    expectCommitted(await p.run(p.member, op("work_item", "update", child1, { state_id: completedStateId })));

    // Parent should NOT be completed yet because child 2 is still unstarted/backlog
    const [parentAfterChild1] = await p.sql("SELECT state_id FROM work_items WHERE id = ?", parentId);
    expect(parentAfterChild1?.state_id).not.toBe(completedStateId);

    // Check automation_runs logged a skipped run
    const runsAfterChild1 = await p.sql(
      "SELECT status, trigger_event FROM automation_runs WHERE rule_id = ? AND work_item_id = ?",
      ruleId,
      child1
    );
    expect(runsAfterChild1).toEqual([{ status: "skipped", trigger_event: "state_changed" }]);

    // 2. Move child 2 to completed
    expectCommitted(await p.run(p.member, op("work_item", "update", child2, { state_id: completedStateId })));

    // Now parent should be completed!
    const [parentAfterChild2] = await p.sql("SELECT state_id FROM work_items WHERE id = ?", parentId);
    expect(parentAfterChild2?.state_id).toBe(completedStateId);

    // Parent should have the automated comment!
    const comments = await p.sql("SELECT body_html, created_by FROM comments WHERE work_item_id = ?", parentId);
    expect(comments.some((c) => String(c.body_html).includes("All sub-items finished"))).toBe(true);

    // Check automation_runs logged a successful run
    const runsAfterChild2 = await p.sql(
      "SELECT status, trigger_event FROM automation_runs WHERE rule_id = ? AND work_item_id = ?",
      ruleId,
      child2
    );
    expect(runsAfterChild2).toEqual([{ status: "success", trigger_event: "state_changed" }]);
  });

  it("loop guard terminates at depth 3 and never runs same rule twice for same root change", async () => {
    const p = await setupProject();

    // Create 3 states: s1, s2, s3
    const s1 = uuid();
    const s2 = uuid();
    const s3 = uuid();
    for (const [id, name, group] of [
      [s1, "State 1", "unstarted"],
      [s2, "State 2", "started"],
      [s3, "State 3", "started"],
    ] as const) {
      expectCommitted(
        await p.run(
          p.member,
          op("state", "create", id, { project_id: p.projectId, name, color: "#123456", state_group: group })
        )
      );
    }

    // Circular rules:
    // Rule 1: when moved to s1, set to s2
    // Rule 2: when moved to s2, set to s1
    const r1 = uuid();
    const r2 = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", r1, {
          project_id: p.projectId,
          name: "R1: s1 -> s2",
          enabled: 1,
          trigger: JSON.stringify({ event: "state_changed", to_state_id: s1 }),
          conditions: JSON.stringify([]),
          actions: JSON.stringify([{ action: "set_field", field: "state_id", value: s2 }]),
        })
      )
    );
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", r2, {
          project_id: p.projectId,
          name: "R2: s2 -> s1",
          enabled: 1,
          trigger: JSON.stringify({ event: "state_changed", to_state_id: s2 }),
          conditions: JSON.stringify([]),
          actions: JSON.stringify([{ action: "set_field", field: "state_id", value: s1 }]),
        })
      )
    );

    const { itemId } = await p.createItem(p.member);

    // Initial move to s1:
    // r1 fires (depth 0 -> changes to s2)
    // r2 fires (depth 1 -> changes to s1)
    // r1 would fire again, but context.executedRules.has(r1) prevents it!
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { state_id: s1 })));

    const finalItem = (await p.sql("SELECT state_id FROM work_items WHERE id = ?", itemId))[0];
    // Did not loop infinitely; completed safely
    expect([s1, s2]).toContain(finalItem?.state_id);

    // Total runs logged for this itemId is exactly 2 (r1 once, r2 once)
    const runs = await p.sql("SELECT rule_id, status FROM automation_runs WHERE work_item_id = ?", itemId);
    expect(runs.length).toBe(2);
    expect(runs.map((r) => r.status)).toEqual(["success", "success"]);
  });

  it("triggers on work_item_created, assigns user, adds label, moves to cycle, and creates notification", async () => {
    const p = await setupProject();

    // Create a label and a cycle
    const labelId = uuid();
    expectCommitted(
      await p.run(p.member, op("label", "create", labelId, { project_id: p.projectId, name: "Bug", color: "#e11d48" }))
    );

    const cycleId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("cycle", "create", cycleId, {
          project_id: p.projectId,
          name: "Sprint 1",
          // Relative to today: work items can't move into a cycle that has already ended.
          start_date: new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10),
          end_date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
        })
      )
    );

    // Rule: when work item created, assign to member2, add Bug label, move to Sprint 1, and notify member2
    const ruleId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Triage on create",
          enabled: 1,
          trigger: JSON.stringify({ event: "work_item_created" }),
          conditions: JSON.stringify([]),
          actions: JSON.stringify([
            { action: "assign", user_id: p.member2.id },
            { action: "add_label", label_id: labelId },
            { action: "move_to_cycle", cycle_id: cycleId },
            { action: "notify", user_id: p.member2.id, title: "New Item", message: "Assigned to you" },
          ]),
        })
      )
    );

    const { itemId } = await p.createItem(p.member, { name: "Incoming Task" });

    // Verify fields were updated by automation
    const [item] = await p.sql("SELECT assignee_ids, label_ids, cycle_id FROM work_items WHERE id = ?", itemId);
    expect(item).toBeDefined();
    expect(JSON.parse(String(item.assignee_ids))).toContain(p.member2.id);
    expect(JSON.parse(String(item.label_ids))).toContain(labelId);
    expect(item.cycle_id).toBe(cycleId);

    // Verify notification was created
    const notifications = await p.sql(
      "SELECT new_value, receiver_id, actor_id FROM notifications WHERE receiver_id = ?",
      p.member2.id
    );
    expect(notifications.some((n) => n.new_value === "Assigned to you" && n.actor_id === "automation")).toBe(true);

    // The history names the automation, not the person who made the rule.
    const history = await p.sql(
      "SELECT DISTINCT actor_id FROM work_item_activities WHERE work_item_id = ? AND field IN ('assignees', 'labels', 'cycles')",
      itemId
    );
    expect(history).toEqual([{ actor_id: "automation" }]);

    // Verify runs table recorded success
    const runs = await p.sql("SELECT status, trigger_event FROM automation_runs WHERE rule_id = ?", ruleId);
    expect(runs).toEqual([{ status: "success", trigger_event: "work_item_created" }]);
  });

  it("respects enabled = 0 flag and does not run disabled rules", async () => {
    const p = await setupProject();

    const ruleId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Disabled Rule",
          enabled: 0,
          trigger: JSON.stringify({ event: "work_item_created" }),
          conditions: JSON.stringify([]),
          actions: JSON.stringify([{ action: "add_comment", comment: "Should not happen" }]),
        })
      )
    );

    const { itemId } = await p.createItem(p.member, { name: "No automation item" });
    const comments = await p.sql("SELECT id FROM comments WHERE work_item_id = ?", itemId);
    expect(comments).toHaveLength(0);

    const runs = await p.sql("SELECT id FROM automation_runs WHERE rule_id = ?", ruleId);
    expect(runs).toHaveLength(0);
  });

  it("serves automation-runs over HTTP: allows members, rejects guests with 403", async () => {
    const p = await setupProject();

    // Trigger one automation so a run exists
    const ruleId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Run test rule",
          enabled: 1,
          trigger: JSON.stringify({ event: "work_item_created" }),
          conditions: JSON.stringify([]),
          actions: JSON.stringify([{ action: "add_comment", comment: "Run logged" }]),
        })
      )
    );

    await p.createItem(p.member, { name: "Item for runs" });

    const runsPath = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/automation-runs`;

    // Guest receives 403
    const guestRes = await callJson(runsPath, { token: p.guest.token });
    expect(guestRes.status).toBe(403);

    // Member receives 200 with list of runs
    const memberRes = await callJson(runsPath, { token: p.member.token });
    expect(memberRes.status).toBe(200);
    const body = memberRes.body as unknown as Array<{ rule_id: string; status: string }>;
    expect(Array.isArray(body)).toBe(true);
    expect(body.some((r) => r.rule_id === ruleId && r.status === "success")).toBe(true);
  });

  it("checks every action like a person's change: no unknown fields, no outsiders", async () => {
    const p = await setupProject();
    const ruleId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Hostile",
          trigger: JSON.stringify({ event: "work_item_created" }),
          actions: JSON.stringify([
            // A field name that would be SQL if it reached the database unchecked.
            {
              action: "set_field",
              field: "name = (SELECT group_concat(user_id) FROM members), priority",
              value: "low",
            },
            { action: "assign", user_id: p.outsider.id },
            { action: "notify", user_id: p.outsider.id, message: "secret" },
          ]),
        })
      )
    );
    const { itemId } = await p.createItem(p.member, { name: "Plain" });
    expect(await p.sql("SELECT name, assignee_ids FROM work_items WHERE id = ?", itemId)).toEqual([
      { name: "Plain", assignee_ids: "[]" },
    ]);
    expect(await p.sql("SELECT 1 FROM notifications WHERE receiver_id = ?", p.outsider.id)).toEqual([]);
    const [run] = await p.sql("SELECT status, actions_taken FROM automation_runs WHERE rule_id = ?", ruleId);
    expect(run!.status).toBe("failed");
    expect(String(run!.actions_taken)).toContain("field_not_settable");
    expect(String(run!.actions_taken)).toContain("receiver_cannot_see_work_item");
  });

  it("works out when a scheduled loop next runs, daily and weekly, in UTC", () => {
    const daily = JSON.stringify({ event: "schedule", every: "day", minute: 9 * 60 });
    expect(nextScheduledRun(daily, at("2026-11-27T08:00:00Z"))).toBe(at("2026-11-27T09:00:00Z"));
    // Exactly at the time it already ran: the next one is tomorrow.
    expect(nextScheduledRun(daily, at("2026-11-27T09:00:00Z"))).toBe(at("2026-11-28T09:00:00Z"));
    // 2026-11-27 is a Friday; weekday 1 is Monday.
    const weekly = JSON.stringify({ event: "schedule", every: "week", weekday: 1, minute: 0 });
    expect(nextScheduledRun(weekly, at("2026-11-27T12:00:00Z"))).toBe(at("2026-11-30T00:00:00Z"));
    expect(nextScheduledRun(JSON.stringify({ event: "state_changed" }), 0)).toBeNull();
    expect(nextScheduledRun(JSON.stringify({ event: "schedule", minute: 1440 }), 0)).toBeNull();
  });

  it("runs a scheduled loop once per slot on the items that meet its conditions", async () => {
    const p = await setupProject();
    const overdue = await p.createItem(p.member, { target_date: "2020-01-01" });
    const onTime = await p.createItem(p.member, { target_date: "2999-01-01" });
    expectCommitted(overdue.result);
    expectCommitted(onTime.result);

    const ruleId = uuid();
    const unsafeId = uuid();
    for (const [id, conditions] of [
      [ruleId, [{ type: "overdue" }]],
      [unsafeId, []],
    ] as const) {
      expectCommitted(
        await p.run(
          p.member,
          op("automation_rule", "create", id, {
            project_id: p.projectId,
            name: "Overdue nudge",
            trigger: JSON.stringify({ event: "schedule", every: "day", minute: 0 }),
            conditions: JSON.stringify(conditions),
            actions: JSON.stringify([{ action: "add_comment", comment: "Past its target date" }]),
          })
        )
      );
    }

    const runLoops = (nowMs: number) => runInDurableObject(p.stub, (instance: WorkspaceDO) => instance.runLoops(nowMs));
    const later = Date.now() + 2 * 86_400_000;
    await runLoops(later);
    await runLoops(later); // same slot: nothing more

    const commentsOn = (itemId: string) => p.sql("SELECT created_by FROM comments WHERE work_item_id = ?", itemId);
    const nudges = await commentsOn(overdue.itemId);
    expect(nudges).toHaveLength(1);
    // Made as the rule's creator, so it can do no more than that person.
    expect(nudges[0]!.created_by).toBe(p.member.id);
    expect(await commentsOn(onTime.itemId)).toHaveLength(0);

    // A loop without a condition would touch every work item: it refuses instead.
    const refused = await p.sql("SELECT status, actions_taken FROM automation_runs WHERE rule_id = ?", unsafeId);
    expect(refused).toHaveLength(1);
    expect(refused[0]!.status).toBe("failed");
    expect(String(refused[0]!.actions_taken)).toContain("condition_required");

    // The next day it runs again.
    await runLoops(later + 86_400_000);
    expect(await commentsOn(overdue.itemId)).toHaveLength(2);
  });

  it("triages bugs by label name, and finds unassigned and soon-due work", async () => {
    const p = await setupProject();
    const labelId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("label", "create", labelId, { project_id: p.projectId, name: "UI Bug", color: "#ff0000" })
      )
    );
    const ruleId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", ruleId, {
          project_id: p.projectId,
          name: "Bug triage",
          trigger: JSON.stringify({ event: "work_item_created" }),
          conditions: JSON.stringify([{ type: "label_name", value: "bug" }]),
          actions: JSON.stringify([{ action: "set_priority", value: "high" }]),
        })
      )
    );
    const bug = await p.createItem(p.member2, { label_ids: [labelId] });
    const plain = await p.createItem(p.member2);
    expectCommitted(bug.result);
    expectCommitted(plain.result);
    const priorityOf = async (id: string) =>
      (await p.sql("SELECT priority FROM work_items WHERE id = ?", id))[0]!.priority;
    expect(await priorityOf(bug.itemId)).toBe("high");
    expect(await priorityOf(plain.itemId)).not.toBe("high");

    // A daily chore: soon-due work nobody owns goes to the rule's creator.
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const due = await p.createItem(p.member2, { target_date: soon });
    const owned = await p.createItem(p.member2, { target_date: soon, assignee_ids: [p.member2.id] });
    expectCommitted(due.result);
    expectCommitted(owned.result);
    const choreId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("automation_rule", "create", choreId, {
          project_id: p.projectId,
          name: "Claim soon-due work",
          trigger: JSON.stringify({ event: "schedule", every: "day", minute: 0 }),
          conditions: JSON.stringify([{ type: "unassigned" }, { type: "due_within_days", value: 3 }]),
          actions: JSON.stringify([{ action: "assign", user_id: p.member.id }]),
        })
      )
    );
    await runInDurableObject(p.stub, (instance: WorkspaceDO) => instance.runLoops(Date.now() + 3_600_000 * 25));
    const assignees = async (id: string) =>
      JSON.parse(String((await p.sql("SELECT assignee_ids FROM work_items WHERE id = ?", id))[0]!.assignee_ids));
    expect(await assignees(due.itemId)).toEqual([p.member.id]);
    expect(await assignees(owned.itemId)).toEqual([p.member2.id]);
  });
});
