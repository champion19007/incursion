// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Work item activity: the server writes one row per change, in the shape the screens read.

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const feed = async (p: TProject, itemId: string) =>
  (
    await p.sql(
      "SELECT verb, field, old_value, new_value FROM work_item_activities WHERE work_item_id = ? ORDER BY created_at, rowid",
      itemId
    )
  ).map((row) => [row.verb, row.field, row.old_value, row.new_value]);

describe("work item activity", () => {
  it("records creation and each change with the names at the time", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member, { name: "Checkout" });
    const labelId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("label", "create", labelId, { project_id: p.projectId, name: "Design", color: "#aa00ff" })
      )
    );
    const [started] = await p.sql(
      "SELECT id, name FROM states WHERE project_id = ? AND state_group = 'started'",
      p.projectId
    );
    expectCommitted(
      await p.run(
        p.member,
        op("work_item", "update", itemId, {
          name: "Checkout redesign",
          priority: "high",
          state_id: started!.id,
          assignee_ids: [p.member2.id],
          label_ids: [labelId],
          description_html: "<p>Plan</p>",
        })
      )
    );
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { assignee_ids: [], label_ids: [] })));

    expect(await feed(p, itemId)).toEqual([
      ["created", null, "", ""],
      ["updated", "name", "Checkout", "Checkout redesign"],
      ["updated", "priority", "none", "high"],
      ["updated", "state", expect.any(String), String(started!.name)],
      ["updated", "description", "", ""],
      ["updated", "assignees", "", "member2"],
      ["updated", "labels", "", "Design"],
      ["updated", "assignees", "member2", ""],
      ["updated", "labels", "Design", ""],
    ]);
    // An update that changes nothing tracked writes nothing.
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { priority: "high" })));
    expect(await feed(p, itemId)).toHaveLength(9);
  });

  it("says who lost a work item when its assignee leaves the project", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member, { name: "Handover", assignee_ids: [p.member2.id] });
    const [membership] = await p.sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      p.projectId,
      p.member2.id
    );
    expectCommitted(await p.run(p.member, op("project_member", "delete", String(membership!.id))));
    expect(await feed(p, itemId)).toEqual([
      ["created", null, "", ""],
      ["updated", "assignees", "member2", ""],
    ]);
  });

  it("records a relation on both work items, each from its own side", async () => {
    const p = await setupProject();
    const { itemId: a } = await p.createItem(p.member);
    const { itemId: b } = await p.createItem(p.member);
    const relationId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("work_item_relation", "create", relationId, { work_item_id: a, related_id: b, relation_type: "blocked_by" })
      )
    );
    expectCommitted(await p.run(p.member, op("work_item_relation", "delete", relationId, {})));
    expect((await feed(p, a)).slice(1)).toEqual([
      ["updated", "blocked_by", "", "ALP-2"],
      ["updated", "blocked_by", "ALP-2", ""],
    ]);
    expect((await feed(p, b)).slice(1)).toEqual([
      ["updated", "blocking", "", "ALP-1"],
      ["updated", "blocking", "ALP-1", ""],
    ]);
  });

  it("is written by the server only, seen by whoever sees the work item, and goes with it", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectRejected(
      await p.run(
        p.member,
        op("work_item_activity", "create", uuid(), { work_item_id: itemId, verb: "updated", field: "name" })
      ),
      403,
      "server_only"
    );
    const seen = async (user: typeof p.member) => {
      const snapshot = await p.snapshot(user);
      return snapshot.ok ? snapshot.value.entities.work_item_activity.length : -1;
    };
    expect(await seen(p.member2)).toBe(1);
    expect(await seen(p.outsider)).toBe(0);
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId, {})));
    expect(await p.sql("SELECT id FROM work_item_activities")).toEqual([]);
  });
});
