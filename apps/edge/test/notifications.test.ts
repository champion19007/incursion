// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// In-app notifications (Phase 3): created by the server for the people who follow a work item.

import { describe, expect, it } from "vitest";
import { connect, type TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const notificationsOf = async (p: TProject, user: TTestUser) => {
  const snapshot = await p.snapshot(user);
  if (!snapshot.ok) throw new Error("snapshot failed");
  return (snapshot.value.entities.notification ?? []).map((n) => ({
    field: n.field,
    new_value: n.new_value,
    old_value: n.old_value,
    actor: n.actor_id,
  }));
};

describe("notifications", () => {
  it("tells a project's admins about a new intake request, not the person who filed it", async () => {
    const p = await setupProject();
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { inbox_view: true })));
    const { itemId } = await p.createItem(p.member2, { name: "Export fails" });
    expectCommitted(await p.run(p.member2, op("intake_item", "create", uuid(), { work_item_id: itemId })));
    // member is the project's admin; member2 filed it.
    expect((await notificationsOf(p, p.member)).filter((n) => n.field === "intake_request")).toEqual([
      { field: "intake_request", new_value: "Export fails", old_value: null, actor: p.member2.id },
    ]);
    expect((await notificationsOf(p, p.member2)).some((n) => n.field === "intake_request")).toBe(false);
  });

  it("tells a new assignee, but not the person who assigned them", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { assignee_ids: [p.member2.id] })));
    expect(await notificationsOf(p, p.member2)).toEqual([
      { field: "assignees", new_value: "member2", old_value: null, actor: p.member.id },
    ]);
    expect(await notificationsOf(p, p.member)).toEqual([]);
    // Unchanged assignees are not told again.
    expectCommitted(
      await p.run(p.member, op("work_item", "update", itemId, { assignee_ids: [p.member2.id, p.member.id] }))
    );
    expect(await notificationsOf(p, p.member2)).toHaveLength(1);
  });

  it("tells followers about comments and state changes", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member, { assignee_ids: [p.member2.id] });
    expectCommitted(
      await p.run(p.member2, op("comment", "create", uuid(), { work_item_id: itemId, body_html: "<p>On it</p>" }))
    );
    // The creator follows the item; the commenter (actor) is not told.
    expect(await notificationsOf(p, p.member)).toEqual([
      { field: "comment", new_value: "On it", old_value: null, actor: p.member2.id },
    ]);

    const [done] = await p.sql("SELECT id FROM states WHERE project_id = ? AND name = 'Done'", p.projectId);
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { state_id: done!.id })));
    // The assignee and the commenter follow it.
    expect((await notificationsOf(p, p.member2)).map((n) => n.field)).toEqual(["assignees", "state"]);
    expect((await notificationsOf(p, p.member2)).at(-1)).toMatchObject({ new_value: "Done", old_value: "Backlog" });
  });

  it("never tells someone about a work item they may not see", async () => {
    const p = await setupProject();
    // A guest without "view all" cannot see items they did not create, even as assignee.
    const { itemId } = await p.createItem(p.member, { assignee_ids: [p.guest.id] });
    expectCommitted(await p.run(p.member, op("comment", "create", uuid(), { work_item_id: itemId, body_html: "x" })));
    expect(await notificationsOf(p, p.guest)).toEqual([]);
    expect(await notificationsOf(p, p.outsider)).toEqual([]);
  });

  it("only the receiver marks a notification read or archived; nobody creates one", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member, { assignee_ids: [p.member2.id] });
    const [note] = await p.sql("SELECT id FROM notifications WHERE receiver_id = ?", p.member2.id);
    const noteId = String(note!.id);
    expectRejected(
      await p.run(p.member, op("notification", "update", noteId, { read_at: 1 })),
      404,
      "notification_not_found"
    );
    const read = expectCommitted(await p.run(p.member2, op("notification", "update", noteId, { read_at: 1 })));
    expect(Number(read.ops[0]!.op.fields.read_at)).toBeGreaterThan(1_700_000_000);
    expectCommitted(await p.run(p.member2, op("notification", "update", noteId, { read_at: null, archived_at: 1 })));
    expectRejected(await p.run(p.member2, op("notification", "create", uuid(), { read_at: null })), 403, "server_only");
    // Deleting the work item removes its notifications.
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId)));
    expect(await p.sql("SELECT count(*) AS n FROM notifications")).toEqual([{ n: 0 }]);
  });

  it("is delivered live to the receiver only", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const receiver = await connect(p.workspace.slug, p.member2);
    receiver.client!.send({ type: "hello", clientId: "receiver-tab-01" });
    await receiver.client!.next((m) => m.type === "welcome");
    const bystander = await connect(p.workspace.slug, p.guest);
    bystander.client!.send({ type: "hello", clientId: "guest-tab-0001" });
    await bystander.client!.next((m) => m.type === "welcome");

    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { assignee_ids: [p.member2.id] })));
    const got = await receiver.client!.next((m) => m.type === "ops");
    // The change, its activity row and the receiver's notification.
    expect((got.ops as { entity: string }[]).map((o) => o.entity)).toEqual([
      "work_item",
      "notification",
      "work_item_activity",
    ]);
    // The guest may not see the item, and never sees the notification.
    await expect(bystander.client!.next((m) => m.type === "ops", 300)).rejects.toThrow(/timed out/);
  });
});
