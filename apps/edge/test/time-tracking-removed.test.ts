// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Time tracking was removed. The entity stays in the frozen sync format and stored rows are kept,
// but nobody can add, change or see them any more.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { workspaceStub } from "../src/auth/stub";
import { mayReplay } from "../src/workspace/sync/model";
import { expectRejected, op, setupProject, uuid } from "./sync-helpers";

describe("time tracking, removed", () => {
  it("refuses every change and keeps old entries out of snapshots and catch-up", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    expectRejected(
      await p.run(
        p.member,
        op("time_entry", "create", uuid(), { work_item_id: itemId, spent_on: "2026-01-05", duration_minutes: 30 })
      ),
      400,
      "time_tracking_removed"
    );

    // An entry logged before the removal stays stored, out of reach.
    const entryId = uuid();
    await p.sql(
      `INSERT INTO time_entries (id, project_id, work_item_id, user_id, spent_on, duration_minutes, note, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, '2026-01-05', 30, '', ?, 1, 1)`,
      entryId,
      p.projectId,
      itemId,
      p.member.id,
      p.member.id
    );
    expectRejected(await p.run(p.member, op("time_entry", "delete", entryId, {})), 400, "time_tracking_removed");
    expect(await p.sql("SELECT id FROM time_entries WHERE id = ?", entryId)).toHaveLength(1);

    const snapshot = await p.snapshot(p.member);
    if (!snapshot.ok) throw new Error("snapshot failed");
    expect(snapshot.value.entities.time_entry).toEqual([]);

    const replayed = await runInDurableObject(workspaceStub(env, p.workspace.id), (_instance, state) =>
      mayReplay(state.storage.sql, p.member.id, "create", "time_entry", p.projectId, p.member.id, entryId)
    );
    expect(replayed).toBe(false);
  });
});
