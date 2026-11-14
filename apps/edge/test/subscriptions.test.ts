// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Work item subscriptions: each person's own choice to follow a work item, or to stop following it.

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const comment = (itemId: string) =>
  op("comment", "create", uuid(), { work_item_id: itemId, body_html: "<p>Update</p>" });

const commentNotes = async (p: TProject, userId: string) =>
  (await p.sql("SELECT id FROM notifications WHERE receiver_id = ? AND field = 'comment'", userId)).length;

describe("work item subscriptions", () => {
  it("notifies whoever subscribes, and stops notifying the creator once they unsubscribe", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectCommitted(
      await p.run(p.member2, op("work_item_subscription", "create", uuid(), { work_item_id: itemId, subscribed: true }))
    );
    expectCommitted(await p.run(p.member, comment(itemId)));
    expect(await commentNotes(p, p.member2.id)).toBe(1);

    const creatorChoice = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("work_item_subscription", "create", creatorChoice, { work_item_id: itemId, subscribed: false })
      )
    );
    expectCommitted(await p.run(p.member2, comment(itemId)));
    expect(await commentNotes(p, p.member.id)).toBe(0);
    expectCommitted(await p.run(p.member, op("work_item_subscription", "update", creatorChoice, { subscribed: true })));
    expectCommitted(await p.run(p.member2, comment(itemId)));
    expect(await commentNotes(p, p.member.id)).toBe(1);
  });

  it("keeps each person's choice to themselves, once per work item", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const choice = uuid();
    expectCommitted(
      await p.run(p.member2, op("work_item_subscription", "create", choice, { work_item_id: itemId, subscribed: true }))
    );
    expectRejected(
      await p.run(
        p.member2,
        op("work_item_subscription", "create", uuid(), { work_item_id: itemId, subscribed: false })
      ),
      409,
      "subscription_exists"
    );
    expectRejected(
      await p.run(p.member, op("work_item_subscription", "update", choice, { subscribed: false })),
      404,
      "subscription_not_found"
    );
    expectRejected(
      await p.run(p.guest, op("work_item_subscription", "create", uuid(), { work_item_id: itemId, subscribed: true })),
      404,
      "work_item_not_found"
    );
    const seen = async (user: typeof p.member) => {
      const snapshot = await p.snapshot(user);
      return snapshot.ok ? snapshot.value.entities.work_item_subscription.length : -1;
    };
    expect(await seen(p.member2)).toBe(1);
    expect(await seen(p.member)).toBe(0);
  });
});
