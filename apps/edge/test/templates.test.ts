// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Work item templates (workspace-do.ts listTemplates, saveTemplate, deleteTemplate).

import { describe, expect, it } from "vitest";
import { call, callJson } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

type TTemplates = { templates: { id: string; name: string; title: string; priority: string; label_ids: string[] }[] };

describe("work item templates", () => {
  it("lets project members keep templates that pre-fill new work items", async () => {
    const p = await setupProject();
    const labelId = uuid();
    expectCommitted(
      await p.run(p.member, op("label", "create", labelId, { project_id: p.projectId, name: "bug", color: "#ff0000" }))
    );
    const path = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/templates`;

    const created = await callJson<{ id: string }>(path, {
      token: p.member2.token,
      body: {
        name: "Bug report",
        title: "Bug: ",
        description_html: "<p>Steps</p>",
        priority: "high",
        label_ids: [labelId],
      },
    });
    expect(created.status).toBe(201);
    expect((await callJson<TTemplates>(path, { token: p.member.token })).body.templates).toEqual([
      expect.objectContaining({ name: "Bug report", title: "Bug: ", priority: "high", label_ids: [labelId] }),
    ]);

    const patch = (body: Record<string, unknown>) =>
      callJson(`${path}/${created.body.id}`, { method: "PATCH", token: p.member.token, body });
    expect((await patch({ priority: "asap" })).body).toMatchObject({ error: "invalid_priority" });
    expect((await patch({ label_ids: [uuid()] })).body).toMatchObject({ error: "label_not_found" });

    // Guests cannot change them; people outside the project cannot see them.
    expect((await call(path, { token: p.guest.token, body: { name: "X" } })).status).toBe(403);
    expect((await call(path, { token: p.admin.token })).status).toBe(404);

    expect((await call(`${path}/${created.body.id}`, { method: "DELETE", token: p.member.token })).status).toBe(204);
    expect((await callJson<TTemplates>(path, { token: p.member.token })).body.templates).toEqual([]);
  });
});
