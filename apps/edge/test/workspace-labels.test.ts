// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Workspace settings > Labels (workspace-do.ts workspaceLabels, addLabelEverywhere).

import { describe, expect, it } from "vitest";
import { call, callJson } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

describe("workspace labels", () => {
  it("lists labels across projects and adds one to every project that lacks it", async () => {
    const p = await setupProject();
    expectCommitted(
      await p.run(p.member, op("label", "create", uuid(), { project_id: p.projectId, name: "Bug", color: "#ff0000" }))
    );
    const second = uuid();
    expectCommitted(await p.run(p.member, op("project", "create", second, { name: "Second", identifier: "SEC" })));
    const path = `/api/workspaces/${p.workspace.slug}/labels/everywhere`;

    const before = await callJson<{ labels: { name: string; projects: number }[]; projects: number }>(path, {
      token: p.admin.token,
    });
    expect(before.body.labels.find((l) => l.name === "Bug")?.projects).toBe(1);

    // "bug" matches "Bug" whatever the case, so only the second project gets one.
    expect((await callJson(path, { token: p.admin.token, body: { name: "bug", color: "#00ff00" } })).body).toEqual({
      added: 1,
    });
    expect(await p.sql("SELECT name, color FROM labels WHERE project_id = ?", second)).toEqual([
      { name: "bug", color: "#00ff00" },
    ]);
    expect((await call(path, { token: p.member.token })).status).toBe(403);
  });
});
