// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Checklist items inside a work item (workspace v50).

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

describe("checklist items", () => {
  it("lets members add, tick and remove items, seen like the work item; others cannot", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const first = uuid();
    const second = uuid();
    expectCommitted(
      await p.run(p.member2, op("checklist_item", "create", first, { work_item_id: itemId, text: " Write tests " }))
    );
    expectCommitted(
      await p.run(p.member, op("checklist_item", "create", second, { work_item_id: itemId, text: "Ship" }))
    );
    expect(await p.sql("SELECT text, done, project_id FROM checklist_items ORDER BY sort_order")).toEqual([
      { text: "Write tests", done: 0, project_id: p.projectId },
      { text: "Ship", done: 0, project_id: p.projectId },
    ]);

    // Any member ticks any item, not only its author.
    expectCommitted(await p.run(p.member, op("checklist_item", "update", first, { done: true })));
    expect(await p.sql("SELECT done FROM checklist_items WHERE id = ?", first)).toEqual([{ done: 1 }]);

    expectRejected(
      await p.run(p.member, op("checklist_item", "create", uuid(), { work_item_id: itemId, text: "x".repeat(501) })),
      400,
      "invalid_field"
    );
    expectRejected(
      await p.run(p.outsider, op("checklist_item", "create", uuid(), { work_item_id: itemId, text: "Sneak" })),
      404,
      "work_item_not_found"
    );
    expectRejected(
      await p.run(p.outsider, op("checklist_item", "update", first, { done: false })),
      404,
      "work_item_not_found"
    );
    expectRejected(await p.run(p.guest, op("checklist_item", "delete", first, {})), 404, "work_item_not_found");

    const seen = async (user: typeof p.member) => {
      const snapshot = await p.snapshot(user);
      return snapshot.ok ? snapshot.value.entities.checklist_item : [];
    };
    expect(await seen(p.member2)).toHaveLength(2);
    expect(await seen(p.outsider)).toHaveLength(0);

    expectCommitted(await p.run(p.member2, op("checklist_item", "delete", second, {})));
    expect(await p.sql("SELECT id FROM checklist_items")).toEqual([{ id: first }]);
  });

  it("refuses guests, as with links, even on a work item they made", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { guest_view_all_features: true })));
    expectRejected(
      await p.run(p.guest, op("checklist_item", "create", uuid(), { work_item_id: itemId, text: "Mine" })),
      403,
      "member_required"
    );
  });

  it("goes with its work item", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const { itemId: otherItem } = await p.createItem(p.member);
    for (const [workItemId, text] of [
      [itemId, "One"],
      [itemId, "Two"],
      [otherItem, "Stays"],
    ]) {
      expectCommitted(
        await p.run(p.member, op("checklist_item", "create", uuid(), { work_item_id: workItemId, text }))
      );
    }
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId, {})));
    expect(await p.sql("SELECT text FROM checklist_items")).toEqual([{ text: "Stays" }]);
  });
});
