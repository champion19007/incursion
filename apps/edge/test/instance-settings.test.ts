// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Instance settings (Help > Instance settings): soft guardrails an instance admin may turn on.
// Who can create workspaces, and an optional storage cap per workspace. Off by default.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { recountR2 } from "../src/ops/scheduled";
import { call, callJson, createWorkspace, signup, type TTestUser, uniqueSlug } from "./helpers";

const makeInstanceAdmin = (user: TTestUser) =>
  runInDurableObject(authStub(env), (_instance, state) => {
    state.storage.sql.exec("UPDATE users SET is_instance_admin = 1 WHERE id = ?", user.id);
  });

const saveSettings = (admin: TTestUser, body: unknown) =>
  callJson("/api/admin/settings", { method: "PUT", token: admin.token, body });

const upload = (slug: string, user: TTestUser, bytes: number) =>
  call(`/api/workspaces/${slug}/files/upload?name=a.txt`, {
    method: "PUT",
    token: user.token,
    raw: "x".repeat(bytes),
    headers: { "content-type": "text/plain", "content-length": String(bytes) },
  });

const MB = 1024 * 1024;

afterEach(async () => {
  const auth = authStub(env);
  await auth.setInstanceSettings({ workspaceCreation: "everyone", attachmentCapMb: null });
  await auth.setR2StoredBytes(0);
});

describe("instance settings", () => {
  it("are for instance admins only", async () => {
    const user = await signup("settings-not-admin");
    expect((await callJson("/api/admin/settings", { token: user.token })).status).toBe(403);
    expect((await saveSettings(user, { workspaceCreation: "admins", attachmentCapMb: null })).status).toBe(403);
  });

  it("start with no limits, and refuse values that are not settings", async () => {
    const admin = await signup("settings-admin");
    await makeInstanceAdmin(admin);
    const { body } = await callJson("/api/admin/settings", { token: admin.token });
    expect(body).toEqual({ workspaceCreation: "everyone", attachmentCapMb: null });
    expect((await saveSettings(admin, { workspaceCreation: "nobody" })).body).toMatchObject({
      error: "invalid_workspace_creation",
    });
    for (const attachmentCapMb of [0, -5, 1.5, "10"]) {
      // oxlint-disable-next-line no-await-in-loop -- each value on its own
      const { status, body: refused } = await saveSettings(admin, { workspaceCreation: "everyone", attachmentCapMb });
      expect(status).toBe(400);
      expect(refused).toMatchObject({ error: "invalid_attachment_cap" });
    }
  });
});

describe("who can create workspaces", () => {
  it("lets everyone create workspaces by default", async () => {
    await createWorkspace(await signup("creator-default"));
  });

  it("keeps creation to instance admins once set, and lets them still create", async () => {
    const admin = await signup("creation-admin");
    await makeInstanceAdmin(admin);
    expect((await saveSettings(admin, { workspaceCreation: "admins", attachmentCapMb: null })).status).toBe(200);

    const member = await signup("creation-member");
    const refused = await callJson("/api/workspaces", { token: member.token, body: { slug: uniqueSlug("nope") } });
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ error: "workspace_creation_admins_only" });

    await createWorkspace(admin, "admin-made");
  });
});

describe("storage cap per workspace", () => {
  it("accepts uploads when no cap is set", async () => {
    const owner = await signup("cap-none");
    const workspace = await createWorkspace(owner);
    expect((await upload(workspace.slug, owner, 2 * MB)).status).toBe(201);
  });

  it("refuses an upload that would take a workspace past its cap, only in that workspace", async () => {
    const admin = await signup("cap-admin");
    await makeInstanceAdmin(admin);
    expect((await saveSettings(admin, { workspaceCreation: "everyone", attachmentCapMb: 1 })).status).toBe(200);

    const owner = await signup("cap-owner");
    const full = await createWorkspace(owner, "full");
    const other = await createWorkspace(owner, "other");
    expect((await upload(full.slug, owner, MB / 2)).status).toBe(201);
    const refused = await upload(full.slug, owner, MB / 2 + 1);
    expect(refused.status).toBe(507);
    expect(await refused.json()).toMatchObject({ error: "workspace_storage_full" });
    // The presigned path (API scripts) is held to the same cap.
    const presigned = await callJson(`/api/workspaces/${full.slug}/files/upload-url`, {
      token: owner.token,
      body: { fileName: "a.txt", contentType: "text/plain", size: MB },
    });
    expect(presigned.body).toMatchObject({ error: "workspace_storage_full" });
    expect((await upload(other.slug, owner, MB / 2 + 1)).status).toBe(201);
  });

  it("frees space after the daily recount sees files deleted", async () => {
    const admin = await signup("recount-admin");
    await makeInstanceAdmin(admin);
    await saveSettings(admin, { workspaceCreation: "everyone", attachmentCapMb: 1 });
    const owner = await signup("recount-owner");
    const workspace = await createWorkspace(owner);
    const stored = (await (await upload(workspace.slug, owner, MB)).json()) as { key: string };
    expect((await upload(workspace.slug, owner, 1)).status).toBe(507);

    await env.FILES.delete(stored.key);
    await recountR2(env);
    expect((await upload(workspace.slug, owner, 1)).status).toBe(201);
  });
});
