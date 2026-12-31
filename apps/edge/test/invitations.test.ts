// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Email invitations for people with no account yet, a person's own stored data, and changing
// one's name (auth/auth-do.ts, index.ts).

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { addMember, call, callJson, capturedMagicToken, createWorkspace, signup, uniqueEmail } from "./helpers";

describe("email invitations", () => {
  it("invites a new address, emails it, and adds it to the workspace when it signs up through the link", async () => {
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
    const link = new URL(mail.at(-1)!.body.match(/http\S+/)![0]);

    // The page the link opens names the workspace and who sent it, and nothing else.
    const summary = `/api/auth/invitations/${link.searchParams.get("invitation_id")}`;
    expect((await callJson(summary, {})).body).toEqual({ workspace: expect.any(String), inviter: expect.any(String) });
    expect((await call("/api/auth/invitations/nope", {})).status).toBe(404);

    const pending = await callJson<{ invitations: { email: string }[] }>(`/api/workspaces/${workspace.slug}/invites`, {
      token: admin.token,
    });
    expect(pending.body.invitations.map((i) => i.email)).toEqual([email]);

    const signed = await callJson<{ token: string }>("/api/auth/signup", {
      body: {
        email,
        password: "a-strong-password",
        displayName: "Invitee",
        invitationId: link.searchParams.get("invitation_id"),
      },
    });
    expect(signed.status).toBe(201);
    // In the workspace straight away, and the invitation is used up.
    expect((await call(`/api/workspaces/${workspace.slug}`, { token: signed.body.token })).status).toBe(200);
    const after = await callJson<{ invitations: unknown[] }>(`/api/workspaces/${workspace.slug}/invites`, {
      token: admin.token,
    });
    expect(after.body.invitations).toEqual([]);
    expect((await call(summary, {})).status).toBe(404);
  });

  it("keeps an invitation waiting when someone registers the address without proving it", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const path = `/api/workspaces/${workspace.slug}`;
    const email = uniqueEmail("invitee");
    expect((await call(`${path}/invites`, { token: admin.token, body: { email, role: 20 } })).status).toBe(201);

    // A stranger who only knows the address.
    const password = "a-strong-password";
    const stranger = await callJson<{ token: string }>("/api/auth/signup", { body: { email, password } });
    expect(stranger.status).toBe(201);
    expect((await call(path, { token: stranger.body.token })).status).toBe(403);
    const again = await callJson<{ token: string }>("/api/auth/login", { body: { email, password } });
    expect((await call(path, { token: again.body.token })).status).toBe(403);
    const waiting = await callJson<{ invitations: { email: string }[] }>(`${path}/invites`, { token: admin.token });
    expect(waiting.body.invitations.map((i) => i.email)).toEqual([email]);

    // The address's owner signs in by email link and joins.
    await call("/api/auth/magic-link", { body: { email } });
    const owner = await callJson<{ token: string }>("/api/auth/magic-link/verify", {
      body: { token: await capturedMagicToken(email) },
    });
    expect((await call(path, { token: owner.body.token })).status).toBe(200);
  });

  it("joins only the workspace whose link was used until the address is proved", async () => {
    const [ana, ben] = [await signup("ana"), await signup("ben")];
    const [first, second] = [await createWorkspace(ana), await createWorkspace(ben)];
    const email = uniqueEmail("invitee");
    const invite = (slug: string, token: string) =>
      callJson<{ invitation: { id: string } }>(`/api/workspaces/${slug}/invites`, { token, body: { email, role: 15 } });
    const { body } = await invite(first.slug, ana.token);
    await invite(second.slug, ben.token);
    const signed = await callJson<{ token: string }>("/api/auth/signup", {
      body: { email, password: "a-strong-password", invitationId: body.invitation.id },
    });
    expect((await call(`/api/workspaces/${first.slug}`, { token: signed.body.token })).status).toBe(200);
    expect((await call(`/api/workspaces/${second.slug}`, { token: signed.body.token })).status).toBe(403);
  });

  it("does not join through an invitation sent to another address", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const path = `/api/workspaces/${workspace.slug}`;
    const { body } = await callJson<{ invitation: { id: string } }>(`${path}/invites`, {
      token: admin.token,
      body: { email: uniqueEmail("invitee"), role: 15 },
    });
    const other = await callJson<{ token: string }>("/api/auth/signup", {
      body: { email: uniqueEmail("other"), password: "a-strong-password", invitationId: body.invitation.id },
    });
    expect((await call(path, { token: other.body.token })).status).toBe(403);
  });

  it("uses up a waiting invitation when an admin adds the person", async () => {
    const admin = await signup("admin");
    const workspace = await createWorkspace(admin);
    const path = `/api/workspaces/${workspace.slug}`;
    const email = uniqueEmail("invitee");
    await call(`${path}/invites`, { token: admin.token, body: { email, role: 15 } });
    await call("/api/auth/signup", { body: { email, password: "a-strong-password" } });
    // How a server without email finishes an invitation whose link was not used.
    expect((await call(`${path}/members`, { token: admin.token, body: { email, role: 15 } })).status).toBe(201);
    const waiting = await callJson<{ invitations: unknown[] }>(`${path}/invites`, { token: admin.token });
    expect(waiting.body.invitations).toEqual([]);
  });

  it("lets only workspace admins invite, list and cancel, and not for addresses that have an account", async () => {
    const admin = await signup("admin");
    const member = await signup("member");
    const workspace = await createWorkspace(admin);
    await addMember(workspace.slug, admin, member, 15);
    const path = `/api/workspaces/${workspace.slug}/invites`;
    expect((await call(path, { token: member.token, body: { email: uniqueEmail(), role: 15 } })).status).toBe(403);
    expect((await call(path, { token: member.token })).status).toBe(403);
    // Someone with an account is added as a member instead.
    const existing = await callJson<{ error: string }>(path, { token: admin.token, body: { email: member.email } });
    expect(existing).toMatchObject({ status: 409, body: { error: "has_account" } });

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
