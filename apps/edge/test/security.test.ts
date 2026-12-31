// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- requests must run in order */

// Findings of the security review (November 2026), one test each.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { MAX_OWNED_WORKSPACES } from "../src/auth/auth-do";
import { authStub } from "../src/auth/stub";
import { MAX_MCP_BATCH } from "../src/mcp/handler";
import { ROLE } from "../src/workspace/permissions";
import { addMember, call, callJson, createWorkspace, signup, uniqueSlug } from "./helpers";

const mcpBatch = (n: number) => Array.from({ length: n }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" }));

describe("security review fixes", () => {
  it("shows who is in a public project only to its members", async () => {
    const owner = await signup("owner");
    const member = await signup("member");
    const workspace = await createWorkspace(owner);
    await addMember(workspace.slug, owner, member, ROLE.MEMBER);
    const created = await callJson<{ id: string }>(`/api/v1/workspaces/${workspace.slug}/projects`, {
      token: owner.token,
      origin: null,
      body: { name: "Open", identifier: "OPEN", network: 2 },
    });
    expect(created.status).toBe(201);
    const path = `/api/v1/workspaces/${workspace.slug}/projects/${created.body.id}`;

    // The project itself is listed to every workspace member; its member list is not.
    expect((await call(path, { token: member.token, origin: null })).status).toBe(200);
    expect((await call(`${path}/members`, { token: member.token, origin: null })).status).toBe(403);
    expect((await call(`${path}/members`, { token: owner.token, origin: null })).status).toBe(200);
  });

  it("caps an MCP batch, since each call wakes Durable Objects", async () => {
    const user = await signup("mcp");
    const ok = await call("/api/v1/mcp", { token: user.token, origin: null, body: mcpBatch(MAX_MCP_BATCH) });
    expect(ok.status).toBe(200);
    const tooMany = await callJson<{ error: string }>("/api/v1/mcp", {
      token: user.token,
      origin: null,
      body: mcpBatch(MAX_MCP_BATCH + 1),
    });
    expect(tooMany).toMatchObject({ status: 400, body: { error: "batch_too_large" } });
  });

  it("limits how many workspaces one person can own, except on a self-hosted server", async () => {
    const user = await signup("hoarder");
    for (let i = 0; i < MAX_OWNED_WORKSPACES; i += 1) await createWorkspace(user, `own${i}`);
    const extra = await callJson<{ error: string }>("/api/workspaces", {
      token: user.token,
      body: { slug: uniqueSlug("extra"), name: "One too many" },
    });
    expect(extra).toMatchObject({ status: 403, body: { error: "too_many_workspaces" } });
    // Someone else is unaffected.
    await createWorkspace(await signup("other"));

    const setEnv = (next: typeof env) =>
      runInDurableObject(authStub(env), (instance) => void Object.assign(instance, { env: next }));
    await setEnv({ ...env, SELF_HOSTED: "1" });
    try {
      await createWorkspace(user, "own-server");
    } finally {
      await setEnv(env);
    }
  });
});

describe("broken input", () => {
  it("is refused, not a server error", async () => {
    for (const raw of ["null", "1", "{"]) {
      const res = await call("/api/auth/login", {
        method: "POST",
        raw,
        headers: { "content-type": "application/json" },
      });
      expect(res.status).toBe(400);
    }
    expect((await call("/api/auth/me", { cookie: "qq_session=%" })).status).toBe(401);
  });
});

describe("sign-up setting", () => {
  it("tells the sign-in screen whether sign-ups are open, without signing in", async () => {
    const res = await callJson<{ allowSignup: boolean }>("/api/auth/config", { origin: null });
    expect(res).toMatchObject({ status: 200, body: { allowSignup: true } });
  });
});

describe("instance admins from the config", () => {
  it("makes a listed address an instance admin when it signs up, and leaves others alone", async () => {
    const listed = await callJson<{ user: { isInstanceAdmin: boolean } }>("/api/auth/signup", {
      body: { email: "listed-admin@example.com", password: "a-strong-password", displayName: "Listed" },
    });
    expect(listed.body.user.isInstanceAdmin).toBe(true);
    const other = await signup("not-listed");
    const me = await callJson<{ user: { isInstanceAdmin: boolean } }>("/api/auth/me", { token: other.token });
    expect(me.body.user.isInstanceAdmin).toBe(false);
  });
});
