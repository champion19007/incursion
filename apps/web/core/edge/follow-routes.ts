/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { I } from "./relation-routes";
import { one, route, type TEdgeContext, write } from "./router";
import { scope, type TScope } from "./scope";

// Subscriptions
// The same rule the server notifies by (apps/edge sync/notifications.ts): the creator, assignees
// and commenters follow a work item, then each person's own subscribe or unsubscribe wins.

export const isFollowing = async (s: TScope, itemId: string) => {
  const own = await one(
    s.copy,
    "SELECT subscribed FROM work_item_subscriptions WHERE work_item_id = ? AND user_id = ?",
    itemId,
    s.me.id
  );
  if (own) return own.subscribed === 1;
  const item = await one(s.copy, "SELECT created_by, assignee_ids FROM work_items WHERE id = ?", itemId);
  if (!item) return false;
  if (item.created_by === s.me.id || String(item.assignee_ids ?? "").includes(`"${s.me.id}"`)) return true;
  return Boolean(
    await one(s.copy, "SELECT 1 FROM comments WHERE work_item_id = ? AND created_by = ?", itemId, s.me.id)
  );
};

const setFollowing = async (context: TEdgeContext, s: TScope, itemId: string, subscribed: boolean) => {
  const own = await one(
    s.copy,
    "SELECT id FROM work_item_subscriptions WHERE work_item_id = ? AND user_id = ?",
    itemId,
    s.me.id
  );
  if (own) await write(context, s.copy, "work_item_subscription", "update", String(own.id), { subscribed });
  else
    await write(context, s.copy, "work_item_subscription", "create", context.newId(), {
      work_item_id: itemId,
      subscribed,
    });
};

route("GET", `${I}/subscribe`, async (_r, context, { slug, issueId }) => ({
  subscribed: await isFollowing(await scope(context, slug!), issueId!),
}));

route("POST", `${I}/subscribe`, async (_r, context, { slug, issueId }) => {
  await setFollowing(context, await scope(context, slug!), issueId!, true);
  return { subscribed: true };
});

route("DELETE", `${I}/subscribe`, async (_r, context, { slug, issueId }) => {
  await setFollowing(context, await scope(context, slug!), issueId!, false);
  return null;
});
