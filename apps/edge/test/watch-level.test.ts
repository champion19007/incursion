// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Watch level per project (Taiga): notified when involved (the default), for all activity, or
// not at all; a choice on one work item still wins (sync/notifications.ts followers).

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { WORKSPACE_MIGRATIONS } from "../src/workspace/schema";
import type { TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const count = async (p: TProject, user: TTestUser) => {
  const snapshot = await p.snapshot(user);
  return snapshot.ok ? (snapshot.value.entities.notification ?? []).length : -1;
};

const membership = async (p: TProject, user: TTestUser) =>
  String(
    (await p.sql("SELECT id FROM project_members WHERE project_id = ? AND user_id = ?", p.projectId, user.id))[0]!.id
  );

const watch = async (p: TProject, user: TTestUser, level: string) =>
  p.run(user, op("project_member", "update", await membership(p, user), { watch_level: level }));

describe("project watch level", () => {
  it("is each person's own: nobody sets it for someone else, and only known levels", async () => {
    const p = await setupProject();
    expectCommitted(await watch(p, p.member2, "all"));
    expectRejected(
      await p.run(p.member, op("project_member", "update", await membership(p, p.member2), { watch_level: "none" })),
      403,
      "own_watch_level_only"
    );
    expectRejected(await watch(p, p.member2, "loud"), 400, "invalid_field");
  });

  it("all activity tells them about work they are not involved in; none keeps them out", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const states = (await p.sql("SELECT id FROM states WHERE project_id = ? ORDER BY sort_order", p.projectId)).map(
      (row) => String(row.id)
    );
    // Followers hear of state changes; each step moves the item to another state.
    let step = 0;
    const move = (actor: TTestUser) =>
      p.run(actor, op("work_item", "update", itemId, { state_id: states[++step % states.length] }));
    // member2 is not involved: nothing by default.
    expectCommitted(await move(p.member));
    expect(await count(p, p.member2)).toBe(0);
    expectCommitted(await watch(p, p.member2, "all"));
    expectCommitted(await move(p.member));
    expect(await count(p, p.member2)).toBe(1);

    // The creator (member) chooses none, and hears nothing of member2's changes...
    expectCommitted(await watch(p, p.member, "none"));
    expectCommitted(await move(p.member2));
    expect(await count(p, p.member)).toBe(0);
    // ...unless they follow this one work item.
    expectCommitted(
      await p.run(p.member, op("work_item_subscription", "create", uuid(), { work_item_id: itemId, subscribed: 1 }))
    );
    expectCommitted(await move(p.member2));
    expect(await count(p, p.member)).toBe(1);
  });

  it("starts as involved for existing members (workspace v42)", async () => {
    const p = await setupProject();
    const level = WORKSPACE_MIGRATIONS.find((m) => m.version === 42)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("ALTER TABLE project_members DROP COLUMN watch_level");
      state.storage.transactionSync(() => level.up(sql));
      expect(sql.exec("SELECT DISTINCT watch_level FROM project_members").toArray()).toEqual([
        { watch_level: "involved" },
      ]);
    });
  });
});
