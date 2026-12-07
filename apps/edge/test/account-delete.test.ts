// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Deleting your own account (index.ts DELETE /api/users/me, auth-do.ts deleteUser).

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addMember, call, callJson, createWorkspace, signup } from "./helpers";

describe("deleting your own account", () => {
  it("is refused while you are a workspace's only admin, naming it", async () => {
    const ana = await signup("ana");
    const ben = await signup("ben");
    const workspace = await createWorkspace(ana);
    await addMember(workspace.slug, ana, ben, 15);
    const refused = await callJson<{ error: string; workspaces: string[] }>("/api/users/me", {
      method: "DELETE",
      token: ana.token,
    });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: "sole_admin", workspaces: [workspace.name] });
    // Nothing changed.
    expect((await call("/api/auth/me", { token: ana.token })).status).toBe(200);
  });

  it("removes you from your workspaces, signs you out everywhere, and deletes your images and data", async () => {
    const ana = await signup("ana");
    const ben = await signup("ben");
    const workspace = await createWorkspace(ana);
    await addMember(workspace.slug, ana, ben, 15);
    await env.FILES.put(`users/${ben.id}/avatar/x`, "png");
    await call(`/api/users/me/data/${encodeURIComponent("stickies:x")}`, {
      method: "PUT",
      token: ben.token,
      body: { value: "[]" },
    });

    const deleted = await call("/api/users/me", { method: "DELETE", token: ben.token });
    expect(deleted.status).toBe(204);
    expect(deleted.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    expect((await call("/api/auth/me", { token: ben.token })).status).toBe(401);
    const members = await callJson<{ members: { userId: string }[] }>(`/api/workspaces/${workspace.slug}/members`, {
      token: ana.token,
    });
    expect(members.body.members.map((m) => m.userId)).not.toContain(ben.id);
    expect((await env.FILES.list({ prefix: `users/${ben.id}/` })).objects).toEqual([]);
    // The address can sign up afresh.
    expect(
      (
        await callJson("/api/auth/signup", {
          body: { email: ben.email, password: "a-strong-password", displayName: "Ben" },
        })
      ).status
    ).toBe(201);
  });
});
