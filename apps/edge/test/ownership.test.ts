// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Workspace ownership transfer: the owner offers the workspace to another admin, who accepts with
// the emailed link while signed in as themselves (index.ts /api/workspaces/:slug/ownership).

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { AUTH_MIGRATIONS } from "../src/auth/schema";
import { authStub, workspaceStub } from "../src/auth/stub";
import { addMember, call, callJson, createWorkspace, signup } from "./helpers";

const tokenFrom = async (email: string) => {
  const body = (await authStub(env).capturedMail(email)).at(-1)?.body ?? "";
  return decodeURIComponent(body.match(/accept-ownership\?token=([A-Za-z0-9_%-]+)/)?.[1] ?? "");
};

describe("workspace ownership transfer", () => {
  it("lets the owner hand the workspace to another admin, who accepts it by email", async () => {
    const owner = await signup("owner");
    const admin = await signup("next-owner");
    const member = await signup("plain-member");
    const workspace = await createWorkspace(owner, "handover");
    await addMember(workspace.slug, owner, admin, 20);
    await addMember(workspace.slug, owner, member, 15);
    const path = `/api/workspaces/${workspace.slug}/ownership`;

    // Only to an admin, and only by the owner.
    expect((await call(path, { token: owner.token, body: { userId: member.id } })).status).toBe(400);
    expect((await call(path, { token: admin.token, body: { userId: admin.id } })).status).toBe(403);
    const sent = await callJson<{ emailSent: boolean }>(path, { token: owner.token, body: { userId: admin.id } });
    expect(sent.body.emailSent).toBe(true);
    expect(
      (await callJson<{ pending: { toUserId: string } }>(path, { token: owner.token })).body.pending
    ).toMatchObject({ toUserId: admin.id });

    const token = await tokenFrom(admin.email);
    // Someone else signed in cannot use it.
    expect((await call("/api/ownership/accept", { token: member.token, body: { token } })).status).toBe(403);
    const accepted = await callJson<{ slug: string }>("/api/ownership/accept", { token: admin.token, body: { token } });
    expect(accepted.body.slug).toBe(workspace.slug);
    expect((await callJson<{ ownerId: string; pending: unknown }>(path, { token: admin.token })).body).toEqual({
      ownerId: admin.id,
      pending: null,
    });
    const workspaceOwner = await runInDurableObject(workspaceStub(env, workspace.id), (_i, state) =>
      state.storage.sql.exec("SELECT owner_id FROM workspace").one()
    );
    expect(workspaceOwner.owner_id).toBe(admin.id);
    // Used once.
    expect((await call("/api/ownership/accept", { token: admin.token, body: { token } })).status).toBe(400);
    // The old owner is still an admin, but no longer the owner.
    expect((await call(path, { token: owner.token, body: { userId: admin.id } })).status).toBe(403);
  });

  it("lets the owner cancel a request, after which its link stops working", async () => {
    const owner = await signup("owner-cancel");
    const admin = await signup("admin-cancel");
    const workspace = await createWorkspace(owner, "cancel");
    await addMember(workspace.slug, owner, admin, 20);
    const path = `/api/workspaces/${workspace.slug}/ownership`;
    await call(path, { token: owner.token, body: { userId: admin.id } });
    const token = await tokenFrom(admin.email);
    expect((await call(path, { method: "DELETE", token: owner.token })).status).toBe(204);
    expect((await call("/api/ownership/accept", { token: admin.token, body: { token } })).status).toBe(400);
  });

  it("adds the transfers table, going with its workspace (auth v12)", async () => {
    const transfers = AUTH_MIGRATIONS.find((m) => m.version === 12)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE workspaces (id TEXT PRIMARY KEY) STRICT");
      sql.exec("INSERT INTO workspaces (id) VALUES ('w1')");
      state.storage.transactionSync(() => transfers.up(sql));
      sql.exec(
        "INSERT INTO ownership_transfers (workspace_id, from_user, to_user, token_hash, expires_at, created_at) VALUES ('w1', 'a', 'b', 'h', 1, 0)"
      );
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec("DELETE FROM workspaces WHERE id = 'w1'");
      expect(sql.exec("SELECT count(*) AS n FROM ownership_transfers").one().n).toBe(0);
    });
  });
});
