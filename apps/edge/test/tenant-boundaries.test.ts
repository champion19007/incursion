// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Tenant-boundary regressions found by the route audit (docs/tenant-boundaries.md): each test is
// one gap where a person or token reached past the workspace it belongs to.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { addMember, call, callJson, createWorkspace, signup } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

const SLACK = "https://hooks.slack.com/services/T000/B000/abcdefghij";

/** setupProject's Alpha with a connection made by its project admin (p.member). */
const connection = async (provider: string) => {
  const p = await setupProject();
  const integrationId = uuid();
  expectCommitted(
    await p.run(
      p.member,
      op("agile_integration", "create", integrationId, { project_id: p.projectId, provider, repository: "acme/shop" })
    )
  );
  const base = `/api/workspaces/${p.workspace.slug}/agile-hooks/${integrationId}`;
  const removeCreator = () =>
    call(`/api/workspaces/${p.workspace.slug}/members/${p.member.id}`, { method: "DELETE", token: p.admin.token });
  return { ...p, base, removeCreator };
};

describe("tenant boundaries", () => {
  it("a connection's signing secret stops reaching its creator once they leave the workspace", async () => {
    const p = await connection("github");
    expect((await call(`${p.base}/secret`, { token: p.member.token })).status).toBe(200);
    expect((await p.removeCreator()).status).toBe(200);
    expect((await call(`${p.base}/secret`, { token: p.member.token })).status).toBe(404);
  });

  it("a Slack connection's address cannot be changed by its creator once they leave the workspace", async () => {
    const p = await connection("slack");
    const setUrl = () => call(`${p.base}/slack-url`, { method: "PUT", token: p.member.token, body: { url: SLACK } });
    expect((await setUrl()).status).toBe(204);
    expect((await p.removeCreator()).status).toBe(200);
    // Otherwise they could point it at their own channel and keep reading the project's changes.
    expect((await setUrl()).status).toBe(404);
  });

  it("an admin removed after being offered the workspace cannot accept it", async () => {
    const owner = await signup("bound-owner");
    const admin = await signup("bound-admin");
    const workspace = await createWorkspace(owner, "bound");
    await addMember(workspace.slug, owner, admin, 20);
    const path = `/api/workspaces/${workspace.slug}/ownership`;
    expect((await call(path, { token: owner.token, body: { userId: admin.id } })).status).toBe(201);
    const body = (await authStub(env).capturedMail(admin.email)).at(-1)?.body ?? "";
    const token = decodeURIComponent(body.match(/accept-ownership\?token=([A-Za-z0-9_%-]+)/)?.[1] ?? "");

    await call(`/api/workspaces/${workspace.slug}/members/${admin.id}`, { method: "DELETE", token: owner.token });
    expect((await call("/api/ownership/accept", { token: admin.token, body: { token } })).status).toBe(403);
    expect((await callJson<{ ownerId: string }>(path, { token: owner.token })).body.ownerId).toBe(owner.id);
  });

  it("a workspace's SCIM token cannot read or sign out accounts outside the workspace", async () => {
    const owner = await signup("scim-owner");
    const workspace = await createWorkspace(owner, "scimbound");
    const made = await callJson<{ url: string; token: string }>(`/api/workspaces/${workspace.slug}/scim`, {
      method: "POST",
      token: owner.token,
    });
    const scim = (path: string, method = "GET", body?: unknown) =>
      callJson<Record<string, unknown>>(`${new URL(made.body.url).pathname}${path}`, {
        origin: null,
        method,
        ...(body ? { body } : {}),
        headers: { authorization: `Bearer ${made.body.token}` },
      });
    // Someone in another workspace, whose id a person in both could have seen.
    const stranger = await signup("scim-stranger");
    await createWorkspace(stranger, "elsewhere");

    const read = await scim(`/Users/${stranger.id}`);
    expect(read.status).toBe(404);
    expect(JSON.stringify(read.body)).not.toContain(stranger.email);
    expect((await scim(`/Users/${stranger.id}`, "PATCH", { Operations: [{ op: "replace" }] })).status).toBe(404);
    expect((await scim(`/Users/${stranger.id}`, "DELETE")).status).toBe(404);
    expect((await scim(`/Users/${stranger.id}`, "PUT", { active: true })).status).toBe(404);
    const revoked = await runInDurableObject(authStub(env), (_instance, state) =>
      state.storage.sql
        .exec("SELECT count(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NOT NULL", stranger.id)
        .one()
    );
    expect(revoked.n).toBe(0);

    // People the directory provisioned stay visible to it, joined or not.
    const inactive = await scim("/Users", "POST", {
      userName: `later-${uuid().slice(0, 8)}@example.com`,
      active: false,
    });
    expect(inactive.status).toBe(201);
    const activated = await scim(`/Users/${String(inactive.body.id)}`, "PUT", { active: true });
    expect(activated.body).toMatchObject({ active: true });
  });
});
