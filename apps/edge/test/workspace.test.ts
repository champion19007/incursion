// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
/* oxlint-disable no-await-in-loop -- test steps must run in order (rate limits, polling) */

// Workspace membership rules through the real API, so the Durable Object's own checks are exercised.

import { describe, expect, it } from "vitest";
import { ROLE } from "../src/workspace/permissions";
import { WORKSPACE_SCHEMA_VERSION } from "../src/workspace/schema";
import { addMember, call, callJson, createWorkspace, signup } from "./helpers";

const { ADMIN, MEMBER, GUEST } = ROLE;

type TMember = { userId: string; role: number; email?: string };

const setup = async () => {
  const admin = await signup("admin");
  const member = await signup("member");
  const guest = await signup("guest");
  const outsider = await signup("outsider");
  const workspace = await createWorkspace(admin);
  await addMember(workspace.slug, admin, member, MEMBER);
  await addMember(workspace.slug, admin, guest, GUEST);
  return { admin, member, guest, outsider, slug: workspace.slug, workspace };
};

const members = async (slug: string, token: string) =>
  (await callJson<{ members: TMember[] }>(`/api/workspaces/${slug}/members`, { token })).body.members;

describe("workspaces", () => {
  it("creates a workspace with the creator as admin and lists it", async () => {
    const owner = await signup();
    const workspace = await createWorkspace(owner);
    const { body } = await callJson<{ workspaces: { slug: string; role: number }[] }>("/api/workspaces", {
      token: owner.token,
    });
    expect(body.workspaces).toEqual([expect.objectContaining({ slug: workspace.slug, role: ADMIN })]);
  });

  it("reports the workspace schema version", async () => {
    const owner = await signup();
    const workspace = await createWorkspace(owner);
    const { body } = await callJson(`/api/workspaces/${workspace.slug}`, { token: owner.token });
    expect(body).toMatchObject({ role: ADMIN, schemaVersion: WORKSPACE_SCHEMA_VERSION });
  });

  it("rejects taken and invalid slugs", async () => {
    const owner = await signup();
    const workspace = await createWorkspace(owner);
    expect((await call("/api/workspaces", { token: owner.token, body: { slug: workspace.slug } })).status).toBe(409);
    expect((await call("/api/workspaces", { token: owner.token, body: { slug: "Bad Slug!" } })).status).toBe(400);
  });

  it("requires sign-in", async () => {
    expect((await call("/api/workspaces")).status).toBe(401);
    expect((await call("/api/workspaces", { body: { slug: "anon-space" }, origin: null })).status).toBe(401);
  });
});

describe("workspace permissions", () => {
  it("outsiders cannot read a workspace; unknown slugs are 404", async () => {
    const { outsider, slug } = await setup();
    expect((await call(`/api/workspaces/${slug}`, { token: outsider.token })).status).toBe(403);
    expect((await call(`/api/workspaces/${slug}/members`, { token: outsider.token })).status).toBe(403);
    expect((await call("/api/workspaces/does-not-exist", { token: outsider.token })).status).toBe(404);
  });

  it("every role can list members; guests do not see email addresses", async () => {
    const { admin, member, guest, slug } = await setup();
    for (const user of [admin, member]) {
      expect((await members(slug, user.token)).every((m) => typeof m.email === "string")).toBe(true);
    }
    const seenByGuest = await members(slug, guest.token);
    expect(seenByGuest).toHaveLength(3);
    expect(seenByGuest.some((m) => "email" in m)).toBe(false);
  });

  it("only admins add members, who are invited rather than added, and nobody learns who has an account", async () => {
    const { admin, member, guest, outsider, slug } = await setup();
    for (const user of [member, guest]) {
      const result = await callJson(`/api/workspaces/${slug}/members`, {
        token: user.token,
        body: { email: outsider.email, role: GUEST },
      });
      expect(result).toMatchObject({ status: 403, body: { error: "admin_required" } });
    }
    const probe = await callJson(`/api/workspaces/${slug}/members`, {
      token: member.token,
      body: { email: "no-such-person@example.com", role: GUEST },
    });
    expect(probe.status).toBe(403);
    // An address with an account and one without get the same answer, and neither is a member yet.
    const unknown = await callJson(`/api/workspaces/${slug}/members`, {
      token: admin.token,
      body: { email: "no-such-person@example.com", role: GUEST },
    });
    const known = await callJson(`/api/workspaces/${slug}/members`, {
      token: admin.token,
      body: { email: outsider.email, role: GUEST },
    });
    expect([unknown.status, known.status]).toEqual([202, 202]);
    expect(Object.keys(unknown.body as object)).toEqual(Object.keys(known.body as object));
    expect((await call(`/api/workspaces/${slug}`, { token: outsider.token })).status).toBe(403);
    const duplicate = await call(`/api/workspaces/${slug}/members`, {
      token: admin.token,
      body: { email: member.email, role: GUEST },
    });
    expect(duplicate.status).toBe(409);
    const badRole = await call(`/api/workspaces/${slug}/members`, {
      token: admin.token,
      body: { email: outsider.email, role: 7 },
    });
    expect(badRole.status).toBe(400);
  });

  it("only admins change roles, never their own", async () => {
    const { admin, member, guest, slug } = await setup();
    const path = (id: string) => `/api/workspaces/${slug}/members/${id}`;
    expect((await call(path(guest.id), { method: "PATCH", token: member.token, body: { role: MEMBER } })).status).toBe(
      403
    );
    const own = await callJson(path(admin.id), { method: "PATCH", token: admin.token, body: { role: MEMBER } });
    expect(own).toMatchObject({ status: 400, body: { error: "cannot_change_own_role" } });
    const promoted = await callJson(path(guest.id), { method: "PATCH", token: admin.token, body: { role: MEMBER } });
    expect(promoted).toMatchObject({ status: 200, body: { member: { role: MEMBER } } });
  });

  it("only admins remove members, and admins leave instead of removing themselves", async () => {
    const { admin, member, guest, slug } = await setup();
    const path = (id: string) => `/api/workspaces/${slug}/members/${id}`;
    expect((await call(path(guest.id), { method: "DELETE", token: member.token })).status).toBe(403);
    const self = await callJson(path(admin.id), { method: "DELETE", token: admin.token });
    expect(self).toMatchObject({ status: 400, body: { error: "use_leave" } });
    expect((await call(path(guest.id), { method: "DELETE", token: admin.token })).status).toBe(200);
    expect((await call(`/api/workspaces/${slug}`, { token: guest.token })).status).toBe(403);
  });

  it("the only admin cannot leave; members can", async () => {
    const { admin, member, slug } = await setup();
    const leave = (token: string) => callJson(`/api/workspaces/${slug}/leave`, { method: "POST", token });
    expect(await leave(admin.token)).toMatchObject({ status: 400, body: { error: "last_admin" } });
    expect((await leave(member.token)).status).toBe(200);
    // Once there is a second admin, the first may leave.
    const second = await signup("second-admin");
    await addMember(slug, admin, second, ADMIN);
    expect((await leave(admin.token)).status).toBe(200);
  });

  it("keeps each user's workspace list in step with membership changes", async () => {
    const { admin, member, slug } = await setup();
    const list = async (token: string) =>
      (await callJson<{ workspaces: { slug: string; role: number }[] }>("/api/workspaces", { token })).body.workspaces;
    expect(await list(member.token)).toEqual([expect.objectContaining({ slug, role: MEMBER })]);
    await call(`/api/workspaces/${slug}/members/${member.id}`, {
      method: "PATCH",
      token: admin.token,
      body: { role: GUEST },
    });
    expect(await list(member.token)).toEqual([expect.objectContaining({ slug, role: GUEST })]);
    await call(`/api/workspaces/${slug}/members/${member.id}`, { method: "DELETE", token: admin.token });
    expect(await list(member.token)).toEqual([]);
  });
});
