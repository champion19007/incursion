// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Workspace settings > Audit log (workspace-do.ts auditLog, index.ts /audit-log).

import { describe, expect, it } from "vitest";
import { call, callJson } from "./helpers";
import { expectCommitted, op, setupProject } from "./sync-helpers";

type TLog = {
  entries: { actor: string; action: string; entity: string; project: string | null; fields: string[] }[];
  more: boolean;
};

describe("audit log", () => {
  it("shows admins who changed what, with field names but not values", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member, { name: "Secret plan" });
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { priority: "high" })));
    const path = `/api/workspaces/${p.workspace.slug}/audit-log`;

    const log = await callJson<TLog>(path, { token: p.admin.token });
    expect(log.status).toBe(200);
    const latest = log.body.entries[0]!;
    expect(latest).toMatchObject({ action: "update", entity: "work_item", fields: ["priority"] });
    expect(latest.actor).not.toBe("");
    expect(JSON.stringify(log.body)).not.toContain("Secret plan");
    expect(log.body.entries.some((entry) => entry.entity === "work_item" && entry.action === "create")).toBe(true);

    // Members are not admins.
    expect((await call(path, { token: p.member.token })).status).toBe(403);
  });

  it("filters by who, what kind of thing, and project", async () => {
    const p = await setupProject();
    await p.createItem(p.member, { name: "One" });
    const path = `/api/workspaces/${p.workspace.slug}/audit-log`;
    const items = await callJson<TLog>(`${path}?entity=work_item&actor=${p.member.id}&project=${p.projectId}`, {
      token: p.admin.token,
    });
    expect(items.body.entries.length).toBeGreaterThan(0);
    expect(items.body.entries.every((entry) => entry.entity === "work_item")).toBe(true);
    const nobody = await callJson<TLog>(`${path}?actor=${p.admin.id}&entity=work_item`, { token: p.admin.token });
    expect(nobody.body.entries).toEqual([]);
  });
});
