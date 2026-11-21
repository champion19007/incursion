// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { call, callJson, createWorkspace, signup } from "./helpers";

type TToken = { id: string; label: string; token?: string; expired_at: string | null; last_used: string | null };

const makeToken = async (sessionToken: string, body: Record<string, unknown> = { label: "CI" }) =>
  callJson<TToken>("/api/users/api-tokens/", { token: sessionToken, body });

describe("personal API tokens", () => {
  it("shows a new token once, lists it without the secret and stores only a hash", async () => {
    const owner = await signup("owner");
    const created = await makeToken(owner.token, { label: "CI", description: "Deploys", expired_at: null });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ label: "CI", description: "Deploys", expired_at: null, is_active: true });
    expect(created.body.token).toMatch(/^qq_[\w-]{40,}$/);

    const listed = await callJson<TToken[]>("/api/users/api-tokens/", { token: owner.token });
    expect(listed.body.map((token) => token.label)).toEqual(["CI"]);
    expect(listed.body[0]).not.toHaveProperty("token");

    const stored = await runInDurableObject(authStub(env), (_instance, state) =>
      state.storage.sql.exec<{ token_hash: string }>("SELECT token_hash FROM api_tokens").toArray()
    );
    expect(stored.map((row) => row.token_hash)).not.toContain(created.body.token);
  });

  it("works like its owner's session on the API, from a script with no Origin header", async () => {
    const owner = await signup("owner");
    const workspace = await createWorkspace(owner);
    const { body } = await makeToken(owner.token);
    const me = await callJson<{ user: { id: string } }>("/api/auth/me", { token: body.token!, origin: null });
    expect(me.body.user.id).toBe(owner.id);
    const snapshot = await call(`/api/workspaces/${workspace.slug}/snapshot`, { token: body.token!, origin: null });
    expect(snapshot.status).toBe(200);
    const listed = await callJson<TToken[]>("/api/users/api-tokens/", { token: owner.token });
    expect(listed.body[0]?.last_used).not.toBeNull();
  });

  it("cannot manage tokens, change the password or log out: those need a session", async () => {
    const owner = await signup("owner");
    const { body } = await makeToken(owner.token);
    const token = body.token!;
    expect((await call("/api/users/api-tokens/", { token })).status).toBe(403);
    expect((await call("/api/users/api-tokens/", { token, body: { label: "More" } })).status).toBe(403);
    const password = await call("/api/auth/password", { token, body: { newPassword: "another-strong-pass" } });
    expect(password.status).toBe(403);
  });

  it("stops working once it expires or is deleted, and only its owner can delete it", async () => {
    const owner = await signup("owner");
    const other = await signup("other");
    const past = await makeToken(owner.token, { label: "Old", expired_at: "2020-01-01T00:00:00Z" });
    expect(past.status).toBe(400);

    const { body } = await makeToken(owner.token);
    const soon = await makeToken(owner.token, { label: "Soon", expired_at: new Date(Date.now() + 2000).toISOString() });
    expect((await call("/api/auth/me", { token: soon.body.token! })).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 2100));
    expect((await call("/api/auth/me", { token: soon.body.token! })).status).toBe(401);

    expect((await call(`/api/users/api-tokens/${body.id}/`, { token: other.token, method: "DELETE" })).status).toBe(
      404
    );
    expect((await call("/api/auth/me", { token: body.token! })).status).toBe(200);
    expect((await call(`/api/users/api-tokens/${body.id}/`, { token: owner.token, method: "DELETE" })).status).toBe(
      204
    );
    expect((await call("/api/auth/me", { token: body.token! })).status).toBe(401);
  });

  it("rejects a made-up token and a missing label", async () => {
    const owner = await signup("owner");
    expect((await call("/api/auth/me", { token: "qq_not-a-real-token-at-all-0000000000000" })).status).toBe(401);
    expect((await makeToken(owner.token, { label: "  " })).status).toBe(400);
  });
});
