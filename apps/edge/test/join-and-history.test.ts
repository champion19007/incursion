// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Joining a public project yourself (sync/model.ts canJoinProject), a waiting invitation's role,
// and description history (workspace-do.ts descriptionVersions).

import { describe, expect, it } from "vitest";
import { call, callJson, uniqueEmail } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

const refused = (result: unknown, status: number) => expect(result).toMatchObject({ kind: "rejected", status });

describe("joining a public project", () => {
  it("lets a workspace member add themselves to a public project as a member, and nothing more", async () => {
    const p = await setupProject();
    const join = (user: typeof p.outsider, role = 15, userId = user.id) =>
      p.run(user, op("project_member", "create", uuid(), { project_id: p.projectId, user_id: userId, role }));
    // Projects start public (as in Plane); a private one cannot be joined.
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { network: 0 })));
    refused(await join(p.outsider), 403);
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { network: 2 })));
    // Only as a member, never as an admin; and never on someone else's behalf.
    refused(await join(p.outsider, 20), 400);
    refused(await join(p.outsider, 15, p.admin.id), 403);
    expectCommitted(await join(p.outsider));
    expect(
      await p.sql("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?", p.projectId, p.outsider.id)
    ).toEqual([{ role: 15 }]);
    refused(await join(p.outsider), 409);
  });

  it("keeps workspace guests out", async () => {
    const p = await setupProject();
    // The guest is already in the project, so leave first, then try to join back.
    const [membership] = await p.sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      p.projectId,
      p.guest.id
    );
    expectCommitted(await p.run(p.member, op("project_member", "delete", String(membership!.id))));
    refused(
      await p.run(
        p.guest,
        op("project_member", "create", uuid(), { project_id: p.projectId, user_id: p.guest.id, role: 15 })
      ),
      403
    );
  });
});

describe("a waiting invitation's role", () => {
  it("lets admins change it, and refuses others and unknown roles", async () => {
    const p = await setupProject();
    const path = `/api/workspaces/${p.workspace.slug}/invites`;
    const made = await callJson<{ invitation: { id: string } }>(path, {
      token: p.admin.token,
      body: { email: uniqueEmail("later"), role: 15 },
    });
    const one = `${path}/${made.body.invitation.id}`;
    expect((await call(one, { method: "PATCH", token: p.member.token, body: { role: 20 } })).status).toBe(403);
    expect((await call(one, { method: "PATCH", token: p.admin.token, body: { role: 99 } })).status).toBe(400);
    expect((await call(one, { method: "PATCH", token: p.admin.token, body: { role: 5 } })).status).toBe(204);
    const listed = await callJson<{ invitations: { role: number }[] }>(path, { token: p.admin.token });
    expect(listed.body.invitations[0]!.role).toBe(5);
  });
});

describe("description history", () => {
  it("keeps a version per person per ten minutes, newest first, readable by people who can see the item", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member, { name: "Spec", description_html: "<p>one</p>" });
    // The same person typing on: still one version.
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { description_html: "<p>one two</p>" })));
    // Someone else edits: a new version.
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { description_html: "<p>three</p>" })));
    // A change that does not touch the description adds nothing.
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { priority: "high" })));

    const path = `/api/workspaces/${p.workspace.slug}/work-items/${itemId}/description-versions`;
    const list = await callJson<{ versions: { id: string; owned_by: string; description_html?: string }[] }>(path, {
      token: p.member.token,
    });
    expect(list.body.versions.map((v) => v.owned_by)).toEqual([p.member2.id, p.member.id]);
    expect(list.body.versions[0]!.description_html).toBeUndefined();
    const older = await callJson<{ version: { description_html: string } }>(`${path}/${list.body.versions[1]!.id}`, {
      token: p.member.token,
    });
    expect(older.body.version.description_html).toBe("<p>one two</p>");
    // The outsider is not in the project.
    expect((await call(path, { token: p.outsider.token })).status).toBe(404);
  });

  it("keeps the newest 50 versions of an item", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member, { name: "Busy" });
    // Two people taking turns make a new version every time.
    for (let n = 0; n < 52; n += 1) {
      const author = n % 2 ? p.member2 : p.member;
      // oxlint-disable-next-line no-await-in-loop -- versions must be made in order
      const result = await p.run(author, op("work_item", "update", itemId, { description_html: `<p>${n}</p>` }));
      expectCommitted(result);
    }
    const rows = await p.sql(
      "SELECT description_html FROM description_versions WHERE work_item_id = ? ORDER BY last_saved_at, rowid",
      itemId
    );
    expect(rows).toHaveLength(50);
    expect(rows.at(-1)).toEqual({ description_html: "<p>51</p>" });
  });
});
