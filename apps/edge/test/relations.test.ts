// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Work item relations: blocked by (read as "blocking" from the other side), duplicate, relates to.

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const relate = (workItemId: string, relatedId: string, relationType = "blocked_by") =>
  op("work_item_relation", "create", uuid(), {
    work_item_id: workItemId,
    related_id: relatedId,
    relation_type: relationType,
  });

describe("work item relations", () => {
  it("lets admins and members relate work items, once per pair, never to itself", async () => {
    const p = await setupProject();
    const { itemId: a } = await p.createItem(p.member);
    const { itemId: b } = await p.createItem(p.member);
    expectCommitted(await p.run(p.member2, relate(a, b)));
    expectRejected(await p.run(p.member, relate(a, b)), 409, "relation_exists");
    // relates_to reads the same from both sides, so the reverse is the same relation.
    expectCommitted(await p.run(p.member, relate(a, b, "relates_to")));
    expectRejected(await p.run(p.member, relate(b, a, "relates_to")), 409, "relation_exists");
    // blocked_by is directional: b blocked by a is a different relation from a blocked by b.
    expectCommitted(await p.run(p.member, relate(b, a)));
    expectRejected(await p.run(p.member, relate(a, a, "duplicate")), 400, "invalid_field");
    // A guest does not see work items others made, so to them it does not exist.
    expectRejected(await p.run(p.guest, relate(a, b, "duplicate")), 404, "work_item_not_found");
    const [row] = await p.sql(
      "SELECT project_id FROM work_item_relations WHERE work_item_id = ? AND relation_type = 'blocked_by'",
      a
    );
    expect(row?.project_id).toBe(p.projectId);
  });

  it("shows relations only to people who see the work item, and drops them with it", async () => {
    const p = await setupProject();
    const { itemId: a } = await p.createItem(p.member);
    const { itemId: b } = await p.createItem(p.member);
    expectCommitted(await p.run(p.member, relate(a, b, "duplicate")));
    const seen = async (user: typeof p.member) => {
      const snapshot = await p.snapshot(user);
      if (!snapshot.ok) return [];
      return snapshot.value.entities.work_item_relation;
    };
    expect(await seen(p.member2)).toHaveLength(1);
    expect(await seen(p.outsider)).toHaveLength(0);

    expectCommitted(await p.run(p.member, op("work_item", "delete", b, {})));
    expect(await p.sql("SELECT id FROM work_item_relations")).toEqual([]);
  });

  it("cannot be edited, only removed", async () => {
    const p = await setupProject();
    const { itemId: a } = await p.createItem(p.member);
    const { itemId: b } = await p.createItem(p.member);
    const relationId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("work_item_relation", "create", relationId, { work_item_id: a, related_id: b, relation_type: "relates_to" })
      )
    );
    expectRejected(
      await p.run(p.member, op("work_item_relation", "update", relationId, { relation_type: "duplicate" })),
      400,
      "invalid_field"
    );
    expectCommitted(await p.run(p.member, op("work_item_relation", "delete", relationId, {})));
  });

  it("moves with a work item to another project, keeping relations from items left behind", async () => {
    const p = await setupProject();
    const targetId = uuid();
    expectCommitted(await p.run(p.member, op("project", "create", targetId, { name: "Beta", identifier: "BET" })));
    const { itemId: moving } = await p.createItem(p.member);
    const { itemId: staying } = await p.createItem(p.member);
    expectCommitted(await p.run(p.member, relate(moving, staying)));
    expectCommitted(await p.run(p.member, relate(staying, moving, "relates_to")));
    expectCommitted(await p.run(p.member, op("work_item", "update", moving, { project_id: targetId })));
    const relations = await p.sql(
      "SELECT work_item_id, project_id, relation_type FROM work_item_relations ORDER BY relation_type"
    );
    expect(relations).toEqual([
      { work_item_id: moving, project_id: targetId, relation_type: "blocked_by" },
      { work_item_id: staying, project_id: p.projectId, relation_type: "relates_to" },
    ]);
  });
});
