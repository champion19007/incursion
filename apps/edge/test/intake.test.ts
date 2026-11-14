// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Intake (triage): requests filed into a project, then accepted, declined, snoozed or marked duplicate.

import { describe, expect, it } from "vitest";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const enableIntake = async (p: TProject) =>
  expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { inbox_view: true })));

describe("intake", () => {
  it("takes requests only once switched on, once per work item, from admins and members", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member2);
    expectRejected(
      await p.run(p.member2, op("intake_item", "create", uuid(), { work_item_id: itemId })),
      400,
      "intake_disabled"
    );
    await enableIntake(p);
    expectCommitted(await p.run(p.member2, op("intake_item", "create", uuid(), { work_item_id: itemId })));
    expect(await p.sql("SELECT status, source FROM intake_items WHERE work_item_id = ?", itemId)).toEqual([
      { status: -2, source: "IN_APP" },
    ]);
    expectRejected(
      await p.run(p.member, op("intake_item", "create", uuid(), { work_item_id: itemId })),
      409,
      "already_in_intake"
    );
    expectRejected(
      await p.run(p.guest, op("intake_item", "create", uuid(), { work_item_id: itemId })),
      404,
      "work_item_not_found"
    );
  });

  it("records the decision in the work item's activity, and checks duplicates stay in the project", async () => {
    const p = await setupProject();
    await enableIntake(p);
    const { itemId } = await p.createItem(p.member);
    const { itemId: original } = await p.createItem(p.member);
    const intakeId = uuid();
    expectCommitted(await p.run(p.member, op("intake_item", "create", intakeId, { work_item_id: itemId })));
    expectRejected(
      await p.run(p.member, op("intake_item", "update", intakeId, { status: 2, duplicate_to: uuid() })),
      400,
      "invalid_field"
    );
    expectCommitted(
      await p.run(p.member, op("intake_item", "update", intakeId, { status: 2, duplicate_to: original }))
    );
    expectCommitted(await p.run(p.member, op("intake_item", "update", intakeId, { status: 1 })));
    expect(
      await p.sql(
        "SELECT verb FROM work_item_activities WHERE work_item_id = ? AND field = 'intake' ORDER BY rowid",
        itemId
      )
    ).toEqual([{ verb: "2" }, { verb: "1" }]);
    // Deleting the original clears the duplicate link; deleting the request's work item removes the request.
    expectCommitted(await p.run(p.member, op("work_item", "delete", original, {})));
    expect(await p.sql("SELECT duplicate_to FROM intake_items WHERE id = ?", intakeId)).toEqual([
      { duplicate_to: null },
    ]);
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId, {})));
    expect(await p.sql("SELECT id FROM intake_items")).toEqual([]);
  });
});
