// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Estimates: a project's estimate systems and points, and the point each work item carries.

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

/** An estimate system with points 1, 2 and 3; returns its id and the point ids by value. */
const makeEstimate = async (p: TProject, lastUsed = true) => {
  const estimateId = uuid();
  expectCommitted(
    await p.run(
      p.member,
      op("estimate", "create", estimateId, {
        project_id: p.projectId,
        name: "Points",
        type: "points",
        last_used: lastUsed,
      })
    )
  );
  const points: Record<string, string> = {};
  for (const [key, value] of [
    [1, "1"],
    [2, "2"],
    [3, "3"],
  ] as const) {
    const pointId = uuid();
    expectCommitted(
      await p.run(p.member, op("estimate_point", "create", pointId, { estimate_id: estimateId, key, value }))
    );
    points[value] = pointId;
  }
  return { estimateId, points };
};

describe("estimates", () => {
  it("are set up by project admins, one system in use at a time", async () => {
    const p = await setupProject();
    expectRejected(
      await p.run(p.member2, op("estimate", "create", uuid(), { project_id: p.projectId, name: "X", type: "points" })),
      403,
      "project_admin_required"
    );
    const first = await makeEstimate(p);
    const second = await makeEstimate(p);
    expect(await p.sql("SELECT id, last_used FROM estimates ORDER BY created_at, rowid")).toEqual([
      { id: first.estimateId, last_used: 0 },
      { id: second.estimateId, last_used: 1 },
    ]);
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { estimate: second.estimateId })));
    expectRejected(
      await p.run(p.member, op("project", "update", p.projectId, { estimate: uuid() })),
      400,
      "invalid_field"
    );
  });

  it("puts a point on a work item, records it in the activity, and clears it with the point", async () => {
    const p = await setupProject();
    const { points } = await makeEstimate(p);
    const { itemId } = await p.createItem(p.member);
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { estimate_point: points["2"] })));
    expectRejected(
      await p.run(p.member2, op("work_item", "update", itemId, { estimate_point: uuid() })),
      400,
      "invalid_field"
    );
    expect(
      await p.sql(
        "SELECT field, new_value FROM work_item_activities WHERE work_item_id = ? AND field LIKE 'estimate_%'",
        itemId
      )
    ).toEqual([{ field: "estimate_points", new_value: "2" }]);
    expectCommitted(await p.run(p.member, op("estimate_point", "delete", points["2"]!, {})));
    expect(await p.sql("SELECT estimate_point FROM work_items WHERE id = ?", itemId)).toEqual([
      { estimate_point: null },
    ]);
  });

  it("deleting a system clears it from the project and its points from work items", async () => {
    const p = await setupProject();
    const { estimateId, points } = await makeEstimate(p);
    const { itemId } = await p.createItem(p.member, { estimate_point: points["3"] });
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { estimate: estimateId })));
    expectCommitted(await p.run(p.member, op("estimate", "delete", estimateId, {})));
    expect(await p.sql("SELECT estimate FROM projects WHERE id = ?", p.projectId)).toEqual([{ estimate: null }]);
    expect(await p.sql("SELECT estimate_point FROM work_items WHERE id = ?", itemId)).toEqual([
      { estimate_point: null },
    ]);
    expect(await p.sql("SELECT id FROM estimate_points")).toEqual([]);
  });

  it("leaves a work item moved to another project without a point, as points belong to the source's system", async () => {
    const p = await setupProject();
    const { points } = await makeEstimate(p);
    const { itemId } = await p.createItem(p.member, { estimate_point: points["1"] });
    const targetId = uuid();
    expectCommitted(await p.run(p.member, op("project", "create", targetId, { name: "Beta", identifier: "BET" })));
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { project_id: targetId })));
    expect(await p.sql("SELECT project_id, estimate_point FROM work_items WHERE id = ?", itemId)).toEqual([
      { project_id: targetId, estimate_point: null },
    ]);
  });
});
