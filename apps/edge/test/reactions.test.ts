// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Emoji reactions on work items and comments (Plane's issue/reaction.py rules).

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const react = (workItemId: string, reaction: string, commentId?: string) =>
  op("reaction", "create", uuid(), {
    work_item_id: workItemId,
    reaction,
    ...(commentId ? { comment_id: commentId } : {}),
  });

describe("reactions", () => {
  it("lets whoever can see a work item react once per emoji, seen like a comment", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectCommitted(await p.run(p.member2, react(itemId, "👍")));
    expectRejected(await p.run(p.member2, react(itemId, "👍")), 409, "reaction_exists");
    expectCommitted(await p.run(p.member2, react(itemId, "🎉")));
    expectCommitted(await p.run(p.member, react(itemId, "👍")));

    const seen = async (user: typeof p.member) => {
      const snapshot = await p.snapshot(user);
      return snapshot.ok ? snapshot.value.entities.reaction : [];
    };
    expect(await seen(p.member)).toHaveLength(3);
    expect(await seen(p.outsider)).toHaveLength(0);
    expectRejected(await p.run(p.outsider, react(itemId, "👀")), 404, "work_item_not_found");
  });

  it("lets only the person who reacted remove it, and never changes one", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const reactionId = uuid();
    expectCommitted(
      await p.run(p.member2, op("reaction", "create", reactionId, { work_item_id: itemId, reaction: "👍" }))
    );
    expectRejected(await p.run(p.member, op("reaction", "delete", reactionId, {})), 404, "reaction_not_found");
    expectRejected(
      await p.run(p.member2, op("reaction", "update", reactionId, { reaction: "👎" })),
      400,
      "invalid_field"
    );
    expectCommitted(await p.run(p.member2, op("reaction", "delete", reactionId, {})));
  });

  it("reacts to a comment of the same work item, and goes with the comment or work item", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const { itemId: otherItem } = await p.createItem(p.member);
    const commentId = uuid();
    expectCommitted(
      await p.run(p.member, op("comment", "create", commentId, { work_item_id: itemId, body_html: "<p>Hi</p>" }))
    );
    expectRejected(await p.run(p.member2, react(otherItem, "👍", commentId)), 404, "comment_not_found");
    expectCommitted(await p.run(p.member2, react(itemId, "👍", commentId)));
    expectCommitted(await p.run(p.member2, react(itemId, "👍")));

    expectCommitted(await p.run(p.member, op("comment", "delete", commentId, {})));
    expect(await p.sql("SELECT comment_id FROM reactions")).toEqual([{ comment_id: null }]);
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId, {})));
    expect(await p.sql("SELECT id FROM reactions")).toEqual([]);
  });
});
