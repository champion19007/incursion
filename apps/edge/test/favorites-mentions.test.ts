// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Favourites (a person's own shortcuts and folders) and @mention notifications.

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { WORKSPACE_MIGRATIONS } from "../src/workspace/schema";
import type { TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const entitiesOf = async (p: TProject, user: TTestUser) => {
  const snapshot = await p.snapshot(user);
  if (!snapshot.ok) throw new Error("snapshot failed");
  return snapshot.value.entities;
};

const mention = (userId: string) =>
  `<mention-component entity_identifier="${userId}" entity_name="user_mention" id="${uuid()}"></mention-component>`;

describe("favorites", () => {
  it("belong to their owner alone, in folders, and go with what they point at", async () => {
    const p = await setupProject();
    const folderId = uuid();
    expectCommitted(await p.run(p.member, op("favorite", "create", folderId, { entity_type: "folder", name: "Mine" })));
    const projectFav = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("favorite", "create", projectFav, {
          entity_type: "project",
          entity_identifier: p.projectId,
          parent_id: folderId,
        })
      )
    );
    expect((await entitiesOf(p, p.member)).favorite.map((f) => [f.entity_type, f.project_id, f.parent_id])).toEqual([
      ["folder", null, null],
      ["project", p.projectId, folderId],
    ]);
    expect((await entitiesOf(p, p.member2)).favorite).toEqual([]);
    expectRejected(
      await p.run(p.member2, op("favorite", "update", projectFav, { name: "x" })),
      404,
      "favorite_not_found"
    );
    expectRejected(
      await p.run(
        p.member,
        op("favorite", "create", uuid(), { entity_type: "project", entity_identifier: p.projectId })
      ),
      409,
      "favorite_exists"
    );
    // Not in the project: cannot favourite it.
    expectRejected(
      await p.run(
        p.outsider,
        op("favorite", "create", uuid(), { entity_type: "project", entity_identifier: p.projectId })
      ),
      400,
      "invalid_field"
    );

    // Deleting the page deletes its favourite; deleting the folder deletes what is in it.
    const pageId = uuid();
    expectCommitted(await p.run(p.member, op("page", "create", pageId, { project_id: p.projectId, name: "Doc" })));
    expectCommitted(
      await p.run(
        p.member,
        op("favorite", "create", uuid(), { entity_type: "page", entity_identifier: pageId, project_id: p.projectId })
      )
    );
    expectCommitted(await p.run(p.member, op("page", "update", pageId, { archived_at: 1 })));
    expectCommitted(await p.run(p.member, op("page", "delete", pageId, {})));
    expect(await p.sql("SELECT entity_type FROM favorites ORDER BY created_at, rowid")).toEqual([
      { entity_type: "folder" },
      { entity_type: "project" },
    ]);
    expectCommitted(await p.run(p.member, op("favorite", "delete", folderId, {})));
    expect(await p.sql("SELECT id FROM favorites")).toEqual([]);
  });

  it("pins a work item, and drops the pin when the work item is deleted", async () => {
    const p = await setupProject();
    const item = await p.createItem(p.member);
    expectCommitted(
      await p.run(
        p.member,
        op("favorite", "create", uuid(), {
          entity_type: "issue",
          entity_identifier: item.itemId,
          project_id: p.projectId,
        })
      )
    );
    expect(await p.sql("SELECT entity_type, project_id FROM favorites")).toEqual([
      { entity_type: "issue", project_id: p.projectId },
    ]);
    // The rebuilt table (workspace v55) keeps existing favourites.
    const pinned = WORKSPACE_MIGRATIONS.find((m) => m.version === 55)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      state.storage.transactionSync(() => pinned.up(state.storage.sql));
    });
    expect(await p.sql("SELECT entity_type FROM favorites")).toEqual([{ entity_type: "issue" }]);
    expectCommitted(await p.run(p.member, op("work_item", "delete", item.itemId, {})));
    expect(await p.sql("SELECT id FROM favorites")).toEqual([]);
  });
});

describe("mentions", () => {
  it("tells whoever is newly mentioned in a comment or description, once, as a mention", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const commentId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("comment", "create", commentId, { work_item_id: itemId, body_html: `<p>Hey ${mention(p.member2.id)}</p>` })
      )
    );
    // Editing the comment without a new mention tells nobody again.
    expectCommitted(
      await p.run(
        p.member,
        op("comment", "update", commentId, { body_html: `<p>Hey there ${mention(p.member2.id)}</p>` })
      )
    );
    expectCommitted(
      await p.run(p.member, op("work_item", "update", itemId, { description_html: `<p>${mention(p.member2.id)}</p>` }))
    );
    expect(
      (await entitiesOf(p, p.member2)).notification.map((n) => [n.field, n.verb, n.is_mention, n.new_value])
    ).toEqual([
      ["comment", "created", 1, "Hey @member2"],
      ["description", "updated", 1, "@member2"],
    ]);
  });

  it("never tells someone mentioned on a work item they may not see", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectCommitted(
      await p.run(
        p.member,
        op("comment", "create", uuid(), { work_item_id: itemId, body_html: `<p>${mention(p.outsider.id)}</p>` })
      )
    );
    expect(await p.sql("SELECT receiver_id FROM notifications WHERE receiver_id = ?", p.outsider.id)).toEqual([]);
  });
});
