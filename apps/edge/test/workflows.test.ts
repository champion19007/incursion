// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Workflows: a project's states are split into named workflows, and a state name is unique per workflow.

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { WORKSPACE_MIGRATIONS } from "../src/workspace/schema";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const state = (projectId: string, name: string, workflow?: string) => ({
  project_id: projectId,
  name,
  color: "#123456",
  state_group: "backlog",
  ...(workflow ? { workflow } : {}),
});

describe("workflows", () => {
  it("lets each workflow have its own Backlog, but not two", async () => {
    const p = await setupProject();
    expect(await p.sql("SELECT DISTINCT workflow FROM states WHERE project_id = ?", p.projectId)).toEqual([
      { workflow: "Default" },
    ]);
    expectCommitted(await p.run(p.member, op("state", "create", uuid(), state(p.projectId, "Backlog", "Marketing"))));
    expectRejected(
      await p.run(p.member, op("state", "create", uuid(), state(p.projectId, "Backlog", "Marketing"))),
      409,
      "name_taken"
    );
    expectRejected(
      await p.run(p.member, op("state", "create", uuid(), state(p.projectId, "Backlog"))),
      409,
      "name_taken"
    );
  });

  it("keeps every work item in its state when the table is rebuilt", async () => {
    const p = await setupProject();
    const item = await p.createItem(p.member);
    expectCommitted(item.result);
    const before = await p.sql("SELECT state_id FROM work_items WHERE id = ?", item.itemId);
    const workflows = WORKSPACE_MIGRATIONS.find((m) => m.version === 56)!;
    await runInDurableObject(p.stub, (_instance, durable) => {
      durable.storage.transactionSync(() => workflows.up(durable.storage.sql));
    });
    expect(await p.sql("SELECT state_id FROM work_items WHERE id = ?", item.itemId)).toEqual(before);
    expect(await p.sql("SELECT COUNT(*) AS n FROM states WHERE id = ?", before[0]!.state_id)).toEqual([{ n: 1 }]);
  });
});
