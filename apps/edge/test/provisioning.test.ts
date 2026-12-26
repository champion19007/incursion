// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Workspaces and accounts made by a trusted server (index.ts "Provisioning", auth-do.ts provisionUser).

import { describe, expect, it } from "vitest";
import { ROLE } from "../src/workspace/permissions";
import { addMember, call, callJson, capturedMagicToken, createWorkspace, signup, uniqueEmail } from "./helpers";

const KEY = "test-provisioning-key-0123456789abcdef";
const withKey = (key = KEY) => ({ "x-provisioning-key": key });

type TProvisioned = { workspace: { id: string; slug: string; name: string }; owner: { id: string }; token: string };

const provision = (email: string, body: Record<string, unknown> = {}, headers: Record<string, string> = withKey()) =>
  callJson<TProvisioned & { error?: string }>("/api/provision/workspaces", {
    headers,
    origin: null,
    body: { name: "Acme & Co", service: "Chat", owner: { email, displayName: "Olive" }, ...body },
  });

const addPerson = (p: TProvisioned, email: string, headers: Record<string, string> = withKey(), token = p.token) =>
  callJson<{ member: { userId: string; displayName: string }; error?: string }>(
    `/api/workspaces/${p.workspace.slug}/members`,
    { token, headers, origin: null, body: { email, displayName: "Tess", role: 15 } }
  );

const signInByLink = async (email: string) => {
  await call("/api/auth/magic-link", { body: { email } });
  const { body } = await callJson<{ token: string; user: { id: string } }>("/api/auth/magic-link/verify", {
    body: { token: await capturedMagicToken(email) },
  });
  return body;
};

describe("provisioning", () => {
  // Keep this first: it needs an instance with no accounts.
  it("never makes an instance's first account, which would administer it", async () => {
    expect((await provision(uniqueEmail("early"))).body.error).toBe("instance_not_set_up");
    await signup("first");
  });

  it("makes a workspace for someone new, who then opens it with an email link", async () => {
    const email = uniqueEmail("olive");
    const { status, body } = await provision(email);
    expect(status).toBe(201);
    expect(body.workspace.name).toBe("Acme & Co");
    expect(body.workspace.slug).toMatch(/^acme-co-[0-9a-f]{8}$/);

    // Nobody can take the account over by signing up with a password.
    const taken = await call("/api/auth/signup", { body: { email, password: "a-strong-password" } });
    expect(taken.status).toBe(409);

    const olive = await signInByLink(email);
    expect(olive.user.id).toBe(body.owner.id);
    const mine = await callJson<{ workspaces: { slug: string; role: number }[] }>("/api/workspaces", {
      token: olive.token,
    });
    expect(mine.body.workspaces).toMatchObject([{ slug: body.workspace.slug, role: 20 }]);
  });

  it("gives a token for that workspace only, even when the owner has others", async () => {
    const email = uniqueEmail("owner");
    const first = (await provision(email)).body;
    const second = (await provision(email)).body;
    expect(second.owner.id).toBe(first.owner.id);

    const seen = await callJson<{ workspaces: { slug: string }[] }>("/api/v1/workspaces", { token: second.token });
    expect(seen.body.workspaces.map((w) => w.slug)).toEqual([second.workspace.slug]);
    expect((await call(`/api/v1/workspaces/${first.workspace.slug}`, { token: second.token })).status).toBe(403);
  });

  it("refuses without the right key", async () => {
    const email = uniqueEmail("nokey");
    expect((await provision(email, {}, {})).status).toBe(403);
    expect((await provision(email, {}, withKey("wrong"))).status).toBe(403);
    expect((await provision(email, {}, withKey(`${KEY.slice(0, -1)}X`))).status).toBe(403);
    expect((await provision(email, { name: " " })).status).toBe(400);
    expect((await provision("not-an-address")).status).toBe(400);
  });

  it("adds people without an account, but only with the key and an admin's token", async () => {
    const p = (await provision(uniqueEmail("boss"))).body;
    const email = uniqueEmail("tess");
    expect((await addPerson(p, email, {})).status).toBe(404);
    expect((await addPerson(p, email, withKey("wrong"))).status).toBe(403);
    const outsider = await signup("outsider");
    expect((await addPerson(p, email, withKey(), outsider.token)).status).toBe(403);

    const added = await addPerson(p, email);
    expect(added.status).toBe(201);
    expect(added.body.member.displayName).toBe("Tess");
    const tess = await signInByLink(email);
    expect(tess.user.id).toBe(added.body.member.userId);
    const wants = await callJson<Record<string, boolean>>("/api/auth/email-preferences", { token: tess.token });
    expect(wants.status).toBe(200);
    expect(new Set(Object.values(wants.body))).toEqual(new Set([false]));
  });

  it("does not hand a workspace to someone who registered another person's address", async () => {
    const p = (await provision(uniqueEmail("boss"))).body;
    // A password account whose address nobody ever confirmed.
    const squatter = await signup("squatter");
    expect((await addPerson(p, squatter.email)).body.error).toBe("password_account");
    expect((await provision(squatter.email)).body.error).toBe("password_account");

    // Once the address's owner signs in, the squatter is shut out and the owner can be added.
    await signInByLink(squatter.email);
    const again = await call("/api/auth/login", { body: { email: squatter.email, password: "a-strong-password" } });
    expect(again.status).toBe(401);
    expect((await addPerson(p, squatter.email)).status).toBe(201);
  });

  it("accepts an account its owner opened by email link, even after they add a password", async () => {
    const p = (await provision(uniqueEmail("boss"))).body;
    const email = uniqueEmail("link");
    const { token } = await signInByLink(email);
    const set = await call("/api/auth/password", { token, body: { newPassword: "a-strong-password" } });
    expect(set.status).toBe(200);
    expect((await addPerson(p, email)).status).toBe(201);
  });

  it("lets the service account run a project and put people in it", async () => {
    const p = (await provision(uniqueEmail("boss"))).body;
    const v1 = `/api/v1/workspaces/${p.workspace.slug}`;
    const project = await callJson<{ id: string }>(`${v1}/projects`, {
      token: p.token,
      body: { name: "Tasks", identifier: "TASK" },
    });
    expect(project.status).toBe(201);
    const tess = (await addPerson(p, uniqueEmail("tess"))).body.member.userId;

    const item = (name: string) =>
      callJson(`${v1}/projects/TASK/work-items`, { token: p.token, body: { name, assignee_ids: [tess] } });
    expect((await item("Too early")).status).toBe(400);
    const join = () => call(`${v1}/projects/TASK/members`, { token: p.token, body: { user_id: tess } });
    expect((await join()).status).toBe(201);
    expect((await join()).status).toBe(409);
    expect((await item("Now it works")).status).toBe(201);
  });
});

describe("adding project members over the API", () => {
  it("is for project admins, and for people in the workspace", async () => {
    const admin = await signup("projadmin");
    const workspace = await createWorkspace(admin);
    const outsider = await signup("projoutsider");
    const v1 = `/api/v1/workspaces/${workspace.slug}/projects`;
    await call(v1, { token: admin.token, body: { name: "Web", identifier: "WEB" } });
    const add = (token: string, user_id: unknown) => call(`${v1}/WEB/members`, { token, body: { user_id } });
    // Outside the workspace: 404, so they can't learn which projects exist.
    expect((await add(outsider.token, outsider.id)).status).toBe(404);
    const member = await signup("projmember");
    await addMember(workspace.slug, admin, member, ROLE.MEMBER);
    // Inside it but not a project admin: may not add someone else.
    expect((await add(member.token, outsider.id)).status).toBe(403);
    expect((await add(admin.token, outsider.id)).status).toBeGreaterThanOrEqual(400);
    expect((await add(admin.token, 7)).status).toBe(400);
  });
});
