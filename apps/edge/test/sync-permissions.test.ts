// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
/* oxlint-disable no-await-in-loop -- permission cases run in order against shared state */

// One test per permission rule ported from the Django API (app/views/project, state, issue, label,
// comment). Every case goes through the real engine inside the workspace Durable Object.

import { describe, expect, it } from "vitest";
import { ROLE } from "../src/workspace/permissions";
import { connect } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const { ADMIN, MEMBER, GUEST } = ROLE;

describe("projects", () => {
  it("workspace admins and members create projects; guests cannot", async () => {
    const { run, admin, outsider, guest } = await setupProject();
    expectCommitted(await run(admin, op("project", "create", uuid(), { name: "By admin", identifier: "ADM" })));
    expectCommitted(await run(outsider, op("project", "create", uuid(), { name: "By member", identifier: "MEM" })));
    expectRejected(
      await run(guest, op("project", "create", uuid(), { name: "By guest", identifier: "GST" })),
      403,
      "member_required"
    );
  });

  it("project identifiers are unique in the workspace", async () => {
    const { run, outsider } = await setupProject();
    expectRejected(
      await run(outsider, op("project", "create", uuid(), { name: "Dup", identifier: "ALP" })),
      409,
      "identifier_taken"
    );
  });

  it("only a project admin or a workspace admin may edit or delete a project", async () => {
    const { run, projectId, admin, member, member2, guest } = await setupProject();
    expectRejected(
      await run(member2, op("project", "update", projectId, { name: "No" })),
      403,
      "project_admin_required"
    );
    expectRejected(await run(guest, op("project", "update", projectId, { name: "No" })), 403, "project_admin_required");
    expectCommitted(await run(member, op("project", "update", projectId, { name: "Renamed by project admin" })));
    expectCommitted(await run(admin, op("project", "update", projectId, { name: "Renamed by workspace admin" })));
    expectRejected(await run(member2, op("project", "delete", projectId)), 403, "project_admin_required");
    expectCommitted(await run(admin, op("project", "delete", projectId)));
  });
});

describe("project members", () => {
  it("only project admins add members, and never above the person's workspace role", async () => {
    const { run, projectId, member, member2, outsider, guest } = await setupProject();
    expectRejected(
      await run(
        member2,
        op("project_member", "create", uuid(), { project_id: projectId, user_id: outsider.id, role: MEMBER })
      ),
      403,
      "project_admin_required"
    );
    expectRejected(
      await run(
        member,
        op("project_member", "create", uuid(), { project_id: projectId, user_id: outsider.id, role: 25 })
      ),
      400,
      "invalid_field"
    );
    const guestRow = await run(
      member,
      op("project_member", "create", uuid(), { project_id: projectId, user_id: guest.id, role: GUEST })
    );
    expectRejected(guestRow, 409, "already_a_member");
    expectCommitted(
      await run(
        member,
        op("project_member", "create", uuid(), { project_id: projectId, user_id: outsider.id, role: MEMBER })
      )
    );
  });

  it("a workspace guest can only be a project guest; non-workspace members cannot be added", async () => {
    const { run, member, outsider, guest, sql } = await setupProject();
    const otherProject = uuid();
    expectCommitted(await run(member, op("project", "create", otherProject, { name: "Beta", identifier: "BET" })));
    expectRejected(
      await run(
        member,
        op("project_member", "create", uuid(), { project_id: otherProject, user_id: guest.id, role: MEMBER })
      ),
      400,
      "role_above_workspace_role"
    );
    expectRejected(
      await run(
        member,
        op("project_member", "create", uuid(), { project_id: otherProject, user_id: uuid(), role: GUEST })
      ),
      400,
      "not_a_workspace_member"
    );
    expect(await sql("SELECT count(*) AS n FROM project_members WHERE project_id = ?", otherProject)).toEqual([
      { n: 1 },
    ]);
    expect(outsider).toBeDefined();
  });

  it("nobody changes their own project role unless they are a workspace admin", async () => {
    const { run, projectId, member, admin, sql } = await setupProject();
    const [own] = await sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      projectId,
      member.id
    );
    expectRejected(
      await run(member, op("project_member", "update", String(own!.id), { role: MEMBER })),
      400,
      "cannot_change_own_role"
    );
    // The workspace admin joins the project and may then adjust their own role.
    const adminRow = uuid();
    expectCommitted(
      await run(
        member,
        op("project_member", "create", adminRow, { project_id: projectId, user_id: admin.id, role: MEMBER })
      )
    );
    expectCommitted(await run(admin, op("project_member", "update", adminRow, { role: ADMIN })));
  });

  it("only project admins change others' roles; the last admin cannot be demoted or removed", async () => {
    const { run, projectId, member, member2, sql } = await setupProject();
    const [m2] = await sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      projectId,
      member2.id
    );
    const [owner] = await sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      projectId,
      member.id
    );
    expectRejected(
      await run(member2, op("project_member", "update", String(owner!.id), { role: GUEST })),
      403,
      "project_admin_required"
    );
    expectRejected(await run(member, op("project_member", "delete", String(owner!.id))), 400, "last_project_admin");
    expectCommitted(await run(member, op("project_member", "update", String(m2!.id), { role: GUEST })));
  });

  it("members may leave; only admins remove others", async () => {
    const { run, projectId, member2, guest, sql } = await setupProject();
    const [g] = await sql("SELECT id FROM project_members WHERE project_id = ? AND user_id = ?", projectId, guest.id);
    const [m2] = await sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      projectId,
      member2.id
    );
    expectRejected(await run(member2, op("project_member", "delete", String(g!.id))), 403, "project_admin_required");
    expectCommitted(await run(member2, op("project_member", "delete", String(m2!.id))));
  });
});

describe("states and labels", () => {
  it("only project admins create, update or delete states (stricter than Django's update rule)", async () => {
    const { run, projectId, member, member2, guest, defaultStateId } = await setupProject();
    const state = { project_id: projectId, name: "Review", color: "#aa00aa", state_group: "started" };
    expectRejected(await run(member2, op("state", "create", uuid(), state)), 403, "project_admin_required");
    expectRejected(
      await run(guest, op("state", "update", defaultStateId, { name: "Renamed" })),
      403,
      "project_admin_required"
    );
    expectRejected(
      await run(member2, op("state", "update", defaultStateId, { name: "Renamed" })),
      403,
      "project_admin_required"
    );
    const stateId = uuid();
    expectCommitted(await run(member, op("state", "create", stateId, state)));
    expectCommitted(await run(member, op("state", "update", stateId, { name: "In review" })));
    expectCommitted(await run(member, op("state", "delete", stateId)));
  });

  it("a state in use cannot be deleted", async () => {
    const { run, member, projectId, createItem } = await setupProject();
    const stateId = uuid();
    expectCommitted(
      await run(
        member,
        op("state", "create", stateId, {
          project_id: projectId,
          name: "Used",
          color: "#010203",
          state_group: "started",
        })
      )
    );
    expectCommitted((await createItem(member, { state_id: stateId })).result);
    expectRejected(await run(member, op("state", "delete", stateId)), 400, "state_in_use");
  });

  it("only project admins manage labels", async () => {
    const { run, projectId, member, member2 } = await setupProject();
    const label = { project_id: projectId, name: "Bug", color: "#ff0000" };
    expectRejected(await run(member2, op("label", "create", uuid(), label)), 403, "project_admin_required");
    const labelId = uuid();
    expectCommitted(await run(member, op("label", "create", labelId, label)));
    expectRejected(
      await run(member2, op("label", "update", labelId, { name: "Defect" })),
      403,
      "project_admin_required"
    );
    expectRejected(await run(member2, op("label", "delete", labelId)), 403, "project_admin_required");
  });
});

describe("work items", () => {
  it("admins and members create work items; guests and outsiders cannot", async () => {
    const { createItem, member, member2, guest, outsider } = await setupProject();
    expectCommitted((await createItem(member)).result);
    expectCommitted((await createItem(member2)).result);
    expectRejected((await createItem(guest)).result, 403, "member_required");
    expectRejected((await createItem(outsider)).result, 403, "not_a_project_member");
  });

  it("members update any visible item; the creator keeps editing rights after becoming a guest", async () => {
    const { run, createItem, member, member2, projectId, sql } = await setupProject();
    const { itemId } = await createItem(member2);
    expectCommitted(await run(member, op("work_item", "update", itemId, { priority: "low" })));
    const [m2] = await sql(
      "SELECT id FROM project_members WHERE project_id = ? AND user_id = ?",
      projectId,
      member2.id
    );
    expectCommitted(await run(member, op("project_member", "update", String(m2!.id), { role: GUEST })));
    expectCommitted(await run(member2, op("work_item", "update", itemId, { name: "Still mine" })));
  });

  it("only admins or the creator delete a work item", async () => {
    const { run, createItem, member, member2 } = await setupProject();
    const byOwner = await createItem(member);
    const byMember2 = await createItem(member2);
    expectRejected(await run(member2, op("work_item", "delete", byOwner.itemId)), 403, "admin_or_creator_required");
    expectCommitted(await run(member2, op("work_item", "delete", byMember2.itemId)));
    expectCommitted(await run(member, op("work_item", "delete", byOwner.itemId)));
  });

  it("guests cannot see or touch others' items unless the project allows it", async () => {
    const { run, createItem, member, guest, projectId } = await setupProject();
    const { itemId } = await createItem(member);
    expectRejected(await run(guest, op("work_item", "update", itemId, { name: "x" })), 404, "work_item_not_found");
    expectCommitted(await run(member, op("project", "update", projectId, { guest_view_all_features: true })));
    // Visible now, but guests still may not edit others' items.
    expectRejected(await run(guest, op("work_item", "update", itemId, { name: "x" })), 403, "member_required");
  });

  it("assignees must be project members and labels must belong to the project", async () => {
    const { createItem, member, outsider } = await setupProject();
    expect((await createItem(member, { assignee_ids: [outsider.id] })).result).toMatchObject({ field: "assignee_ids" });
    expect((await createItem(member, { label_ids: [uuid()] })).result).toMatchObject({ field: "label_ids" });
  });
});

describe("comments", () => {
  it("any project role comments on items it can see; guests not on hidden items", async () => {
    const { run, createItem, member, guest, projectId } = await setupProject();
    const { itemId } = await createItem(member);
    const comment = () => op("comment", "create", uuid(), { work_item_id: itemId, body_html: "<p>hello</p>" });
    expectRejected(await run(guest, comment()), 403, "cannot_see_work_item");
    expectCommitted(await run(member, op("project", "update", projectId, { guest_view_all_features: true })));
    expectCommitted(await run(guest, comment()));
  });

  it("only the author or a project admin edits or deletes a comment", async () => {
    const { run, createItem, member, member2 } = await setupProject();
    const { itemId } = await createItem(member);
    const commentId = uuid();
    expectCommitted(
      await run(member2, op("comment", "create", commentId, { work_item_id: itemId, body_html: "<p>mine</p>" }))
    );
    const otherId = uuid();
    expectCommitted(
      await run(member, op("comment", "create", otherId, { work_item_id: itemId, body_html: "<p>owner's</p>" }))
    );
    expectRejected(
      await run(member2, op("comment", "update", otherId, { body_html: "<p>x</p>" })),
      403,
      "admin_or_author_required"
    );
    expectCommitted(await run(member2, op("comment", "update", commentId, { body_html: "<p>edited</p>" })));
    expectCommitted(await run(member, op("comment", "delete", commentId)));
  });
});

describe("visibility", () => {
  it("snapshots contain only what each user may see", async () => {
    const { run, createItem, member, guest, outsider, snapshot } = await setupProject();
    const secretId = uuid();
    expectCommitted(
      await run(member, op("project", "create", secretId, { name: "Secret", identifier: "SEC", network: 0 }))
    );
    await createItem(member);

    const ofGuest = await snapshot(guest);
    const ofOutsider = await snapshot(outsider);
    if (!ofGuest.ok || !ofOutsider.ok) throw new Error("snapshot failed");
    expect(ofGuest.value.entities.work_item).toEqual([]);
    expect(ofGuest.value.entities.state.length).toBe(5);
    // The outsider sees the public project's name only, nothing inside it, and not the secret project.
    expect(ofOutsider.value.entities.project.map((p) => p.identifier)).toEqual(["ALP"]);
    expect(ofOutsider.value.entities.state).toEqual([]);
  });

  it("live operations reach only users allowed to see them", async () => {
    const { workspace, run, member, guest, outsider, projectId, sql } = await setupProject();
    const [{ seq }] = (await sql("SELECT max(seq) AS seq FROM oplog")) as [{ seq: number }];
    const g = (await connect(workspace.slug, guest)).client!;
    g.send({ type: "hello", clientId: "client-guest-vis", lastSeq: Number(seq) });
    await g.next((m) => m.type === "welcome");
    const o = (await connect(workspace.slug, outsider)).client!;
    o.send({ type: "hello", clientId: "client-outsider-v", lastSeq: Number(seq) });
    await o.next((m) => m.type === "welcome");

    expectCommitted(
      await run(member, op("work_item", "create", uuid(), { project_id: projectId, name: "Hidden from guest" }))
    );
    await expect(g.next((m) => m.type === "ops", 300)).rejects.toThrow(/timed out/);
    await expect(o.next((m) => m.type === "ops", 300)).rejects.toThrow(/timed out/);
    g.close();
    o.close();
  });

  it("a new project member is told to reload; a removed member receives the removal", async () => {
    const { workspace, run, member, outsider, projectId, sql } = await setupProject();
    const [{ seq }] = (await sql("SELECT max(seq) AS seq FROM oplog")) as [{ seq: number }];
    const o = (await connect(workspace.slug, outsider)).client!;
    o.send({ type: "hello", clientId: "client-outsider-r", lastSeq: Number(seq) });
    await o.next((m) => m.type === "welcome");
    const membershipId = uuid();
    expectCommitted(
      await run(
        member,
        op("project_member", "create", membershipId, { project_id: projectId, user_id: outsider.id, role: MEMBER })
      )
    );
    await o.next((m) => m.type === "resync");
    expectCommitted(await run(member, op("project_member", "delete", membershipId)));
    const removal = await o.next(
      (m) => m.type === "ops" && (m.ops as { type: string }[]).some((x) => x.type === "delete")
    );
    expect(removal).toBeDefined();
    o.close();
  });

  it("removing someone from the workspace removes them from every project", async () => {
    const { workspace, admin, member2, sql } = await setupProject();
    const { call } = await import("./helpers");
    expect(
      (await call(`/api/workspaces/${workspace.slug}/members/${member2.id}`, { method: "DELETE", token: admin.token }))
        .status
    ).toBe(200);
    expect(await sql("SELECT count(*) AS n FROM project_members WHERE user_id = ?", member2.id)).toEqual([{ n: 0 }]);
    expect(await sql("SELECT count(*) AS n FROM oplog WHERE entity = 'project_member' AND type = 'delete'")).toEqual([
      { n: 1 },
    ]);
  });
});
