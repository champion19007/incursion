// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Time tracking (Phase 4): Django's rules from app/views/time_entry.py, one test per rule.

import { describe, expect, it } from "vitest";
import { ROLE } from "../src/workspace/permissions";
import type { TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const today = () => new Date().toISOString().slice(0, 10);

const log = (p: TProject, actor: TTestUser, itemId: string, fields: Record<string, unknown> = {}) => {
  const entryId = uuid();
  return p
    .run(
      actor,
      op("time_entry", "create", entryId, { work_item_id: itemId, spent_on: today(), duration_minutes: 30, ...fields })
    )
    .then((result) => ({ entryId, result }));
};

const visibleEntries = async (p: TProject, user: TTestUser) => {
  const snapshot = await p.snapshot(user);
  if (!snapshot.ok) throw new Error("snapshot failed");
  return (snapshot.value.entities.time_entry ?? []).map((entry) => String(entry.user_id));
};

describe("time tracking", () => {
  it("lets project admins and members log time; the server records who and where", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const { result } = await log(p, p.member2, itemId, { note: "  pairing  " });
    const [committed] = expectCommitted(result).ops;
    expect(committed!.op.fields).toMatchObject({
      project_id: p.projectId,
      user_id: p.member2.id,
      duration_minutes: 30,
      note: "pairing",
    });
    expectCommitted((await log(p, p.member, itemId)).result);
  });

  it("refuses guests and people outside the project", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectRejected((await log(p, p.guest, itemId)).result, 403, "member_required");
    expectRejected((await log(p, p.outsider, itemId)).result, 403, "not_a_project_member");
    // A workspace admin outside the project has no project role either.
    expectRejected((await log(p, p.admin, itemId)).result, 403, "not_a_project_member");
  });

  it("checks the duration, the date and the work item", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectRejected((await log(p, p.member2, itemId, { duration_minutes: 0 })).result, 400, "invalid_field");
    expectRejected((await log(p, p.member2, itemId, { duration_minutes: 1441 })).result, 400, "invalid_field");
    expectRejected((await log(p, p.member2, itemId, { duration_minutes: 1.5 })).result, 400, "invalid_field");
    expectRejected((await log(p, p.member2, itemId, { spent_on: "2999-01-01" })).result, 400, "invalid_field");
    expectRejected((await log(p, p.member2, uuid())).result, 400, "invalid_field");
    expectRejected((await log(p, p.member2, itemId, { note: "x".repeat(2001) })).result, 400, "invalid_field");
    expectCommitted((await log(p, p.member2, itemId, { duration_minutes: 1440, spent_on: "2026-01-05" })).result);
  });

  it("members edit and delete only their own entries, project admins included", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const { entryId } = await log(p, p.member2, itemId);
    // The project admin sees the entry but may not change it.
    expectRejected(
      await p.run(p.member, op("time_entry", "update", entryId, { duration_minutes: 45 })),
      403,
      "own_entries_only"
    );
    expectRejected(await p.run(p.member, op("time_entry", "delete", entryId)), 403, "own_entries_only");
    const { entryId: adminEntry } = await log(p, p.member, itemId);
    // Another member does not even see it.
    expectRejected(
      await p.run(p.member2, op("time_entry", "update", adminEntry, { note: "mine now" })),
      404,
      "time_entry_not_found"
    );
    expectCommitted(await p.run(p.member2, op("time_entry", "update", entryId, { duration_minutes: 45 })));
    expectRejected(
      await p.run(p.member2, op("time_entry", "update", entryId, { work_item_id: itemId })),
      400,
      "invalid_field"
    );
    expectCommitted(await p.run(p.member2, op("time_entry", "delete", entryId)));
  });

  it("members see their own time; project admins see everyone's", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    await log(p, p.member, itemId);
    await log(p, p.member2, itemId);
    expect(new Set(await visibleEntries(p, p.member))).toEqual(new Set([p.member.id, p.member2.id]));
    expect(await visibleEntries(p, p.member2)).toEqual([p.member2.id]);
    expect(await visibleEntries(p, p.guest)).toEqual([]);
    expect(await visibleEntries(p, p.outsider)).toEqual([]);
  });

  it("a member made guest loses their time tracking; deleting the work item removes its time", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const { entryId } = await log(p, p.member2, itemId);
    const [membership] = await p.sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      p.projectId,
      p.member2.id
    );
    const demoted = expectCommitted(
      await p.run(p.member, op("project_member", "update", String(membership!.id), { role: ROLE.GUEST }))
    );
    expect(demoted.resync).toContain(p.member2.id);
    expect(await visibleEntries(p, p.member2)).toEqual([]);
    expectRejected(await p.run(p.member2, op("time_entry", "delete", entryId)), 403, "member_required");

    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId)));
    expect(await p.sql("SELECT count(*) AS n FROM time_entries")).toEqual([{ n: 0 }]);
  });
});
