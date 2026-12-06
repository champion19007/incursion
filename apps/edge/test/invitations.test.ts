// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Email invitations for people with no account yet, a person's own stored data, and changing
// one's name (auth/auth-do.ts, index.ts).

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import {
  addMember,
  call,
  callJson,
  capturedMagicToken,
  createWorkspace,
  proveEmail,
  signup,
  uniqueEmail,
} from "./helpers";

describe("email invitations", () => {
  it("invites a new address and adds it to the workspace once it opens the emailed link", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const email = uniqueEmail("invitee");
    const invited = await callJson<{ invitation: { id: string; email: string } }>(
      `/api/workspaces/${workspace.slug}/invites`,
      { token: admin.token, body: { email, role: 15 } }
    );
    expect(invited.status).toBe(201);
    const mail = await authStub(env).capturedMail(email);
    expect(mail.at(-1)?.subject).toContain("invited you");

    const pending = await callJson<{ invitations: { email: string }[] }>(`/api/workspaces/${workspace.slug}/invites`, {
      token: admin.token,
    });
    expect(pending.body.invitations.map((i) => i.email)).toEqual([email]);

    const signed = await callJson<{ token: string }>("/api/auth/magic-link/verify", {
      body: { token: await capturedMagicToken(email) },
    });
    expect(signed.status).toBe(201);
    // In the workspace straight away, and the invitation is used up.
    expect((await call(`/api/workspaces/${workspace.slug}`, { token: signed.body.token })).status).toBe(200);
    const after = await callJson<{ invitations: unknown[] }>(`/api/workspaces/${workspace.slug}/invites`, {
      token: admin.token,
    });
    expect(after.body.invitations).toEqual([]);
  });

  it("does not let a password sign-up with the invited address take the seat", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const email = uniqueEmail("squatter");
    await call(`/api/workspaces/${workspace.slug}/invites`, { token: admin.token, body: { email, role: 20 } });
    // Sign-ups are open in tests; a password sign-up proves nothing about the inbox.
    const squatter = await callJson<{ token: string }>("/api/auth/signup", {
      body: { email, password: "a-strong-password" },
    });
    expect(squatter.status).toBe(201);
    expect((await call(`/api/workspaces/${workspace.slug}`, { token: squatter.body.token })).status).toBe(403);
    const pending = await callJson<{ invitations: unknown[] }>(`/api/workspaces/${workspace.slug}/invites`, {
      token: admin.token,
    });
    expect(pending.body.invitations).toHaveLength(1);
  });

  it("lets only workspace admins invite, list and cancel, and not people already in the workspace", async () => {
    const admin = await signup("admin");
    const member = await signup("member");
    const workspace = await createWorkspace(admin);
    await addMember(workspace.slug, admin, member, 15);
    const path = `/api/workspaces/${workspace.slug}/invites`;
    expect((await call(path, { token: member.token, body: { email: uniqueEmail(), role: 15 } })).status).toBe(403);
    expect((await call(path, { token: member.token })).status).toBe(403);
    const existing = await callJson<{ error: string }>(path, { token: admin.token, body: { email: member.email } });
    expect(existing).toMatchObject({ status: 409, body: { error: "already_a_member" } });

    const made = await callJson<{ invitation: { id: string } }>(path, {
      token: admin.token,
      body: { email: uniqueEmail(), role: 5 },
    });
    expect((await call(`${path}/${made.body.invitation.id}`, { method: "DELETE", token: member.token })).status).toBe(
      403
    );
    expect((await call(`${path}/${made.body.invitation.id}`, { method: "DELETE", token: admin.token })).status).toBe(
      204
    );
    expect((await callJson<{ invitations: unknown[] }>(path, { token: admin.token })).body.invitations).toEqual([]);
  });
});

describe("a person's own data", () => {
  it("keeps each person's values to themselves, with sane limits", async () => {
    const ana = await signup("ana");
    const ben = await signup("ben");
    const put = (token: string, key: string, value: unknown) =>
      call(`/api/users/me/data/${key}`, { method: "PUT", token, body: { value } });
    expect((await put(ana.token, "quick-links:ws1", JSON.stringify([{ url: "https://a.example" }]))).status).toBe(204);
    const read = (token: string, key: string) =>
      callJson<{ value: string | null }>(`/api/users/me/data/${key}`, { token });
    expect(JSON.parse((await read(ana.token, "quick-links:ws1")).body.value!)).toEqual([{ url: "https://a.example" }]);
    // The browser sends the key encoded (":" as %3A); it is the same key.
    expect((await put(ana.token, "stickies%3Aws1", "[]")).status).toBe(204);
    expect((await read(ana.token, "stickies:ws1")).body.value).toBe("[]");
    // Ben has his own, empty, value under the same key.
    expect((await read(ben.token, "quick-links:ws1")).body.value).toBeNull();

    expect((await put(ana.token, "Bad Key!", "x")).status).toBe(400);
    expect((await put(ana.token, "big", "x".repeat(200_001))).status).toBe(413);
    expect((await put(ana.token, "nonstring", 42)).status).toBe(400);
  });

  it("changes a person's name everywhere they appear", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const renamed = await callJson<{ user: { displayName: string } }>("/api/users/me/name", {
      method: "PATCH",
      token: admin.token,
      body: { displayName: "  Ada Lovelace " },
    });
    expect(renamed.body.user.displayName).toBe("Ada Lovelace");
    // The cached session must not keep serving the old name.
    const me = await callJson<{ user: { displayName: string } }>("/api/auth/me", { token: admin.token });
    expect(me.body.user.displayName).toBe("Ada Lovelace");
    const members = await callJson<{ members: { userId: string; displayName: string }[] }>(
      `/api/workspaces/${workspace.slug}/members`,
      { token: admin.token }
    );
    expect(members.body.members.find((m) => m.userId === admin.id)?.displayName).toBe("Ada Lovelace");
    expect(
      (await call("/api/users/me/name", { method: "PATCH", token: admin.token, body: { displayName: " " } })).status
    ).toBe(400);
  });
});

describe("invitations when sign-ups are closed", () => {
  it("lets the invited address in only through the emailed link, not a password sign-up", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const email = uniqueEmail("closed");
    await call(`/api/workspaces/${workspace.slug}/invites`, { token: admin.token, body: { email, role: 15 } });
    const auth = authStub(env);
    const password = await auth.signup({ email, password: "a-strong-password", allowSignup: false });
    expect(password).toEqual({ ok: false, status: 403, code: "signup_disabled" });
    const linked = await auth.verifyMagicLink({ token: await capturedMagicToken(email), allowSignup: false });
    expect(linked).toMatchObject({ ok: true, value: { created: true } });
  });
});

describe("invitations for people who already have an account", () => {
  it("are accepted by the person, never applied unasked, and only once the address is proved", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const bob = await signup("bob");
    await createWorkspace(bob, "own");
    const made = await callJson<{ invitation: { id: string } }>(`/api/workspaces/${workspace.slug}/invites`, {
      token: admin.token,
      body: { email: bob.email, role: 15 },
    });
    expect(made.status).toBe(201);
    // The email signs Bob in and takes him to his invitations.
    expect((await authStub(env).capturedMail(bob.email)).at(-1)?.body).toContain("next=%2Finvitations");
    expect((await call(`/api/workspaces/${workspace.slug}`, { token: bob.token })).status).toBe(403);

    // A password account has not proved the address, so it is shown nothing and cannot accept.
    const hidden = await callJson("/api/users/me/invitations", { token: bob.token });
    expect(hidden.body).toEqual({ emailProved: false, invitations: [] });
    const refused = await callJson("/api/users/me/invitations/accept", {
      token: bob.token,
      body: { ids: [made.body.invitation.id] },
    });
    expect(refused).toMatchObject({ status: 403, body: { error: "email_not_proved" } });

    // Opening the emailed link proves it. Bob already has a workspace, so nothing is joined for him.
    const linked = await callJson<{ token: string }>("/api/auth/magic-link/verify", {
      body: { token: await capturedMagicToken(bob.email) },
    });
    expect((await call(`/api/workspaces/${workspace.slug}`, { token: linked.body.token })).status).toBe(403);
    const shown = await callJson<{ invitations: { id: string; slug: string }[] }>("/api/users/me/invitations", {
      token: linked.body.token,
    });
    expect(shown.body.invitations).toMatchObject([{ id: made.body.invitation.id, slug: workspace.slug }]);
    const joined = await callJson<{ joined: string[] }>("/api/users/me/invitations/accept", {
      token: linked.body.token,
      body: { ids: [made.body.invitation.id] },
    });
    expect(joined.body.joined).toEqual([workspace.id]);
    expect((await call(`/api/workspaces/${workspace.slug}`, { token: linked.body.token })).status).toBe(200);
  });

  it("cannot accept an invitation sent to another address", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const made = await callJson<{ invitation: { id: string } }>(`/api/workspaces/${workspace.slug}/invites`, {
      token: admin.token,
      body: { email: uniqueEmail("someone"), role: 20 },
    });
    const mallory = await signup("mallory");
    await proveEmail(mallory);
    const taken = await callJson<{ joined: string[] }>("/api/users/me/invitations/accept", {
      token: mallory.token,
      body: { ids: [made.body.invitation.id] },
    });
    expect(taken.body.joined).toEqual([]);
    expect((await call(`/api/workspaces/${workspace.slug}`, { token: mallory.token })).status).toBe(403);
  });
});
