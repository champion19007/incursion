// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Workspace settings > Security (approved email domains, joining by domain) and Profile > Security
// (active sessions). index.ts, auth-do.ts, workspace-do.ts joinByDomain.

import { describe, expect, it } from "vitest";
import { describeDevice } from "../src/auth/auth-do";
import { ROLE } from "../src/workspace/permissions";
import { addMember, call, callJson, capturedMagicToken, createWorkspace, signup } from "./helpers";

const companyDomain = () => `acme-${crypto.randomUUID().slice(0, 8)}.test`;

/** An account with a session from an email link (which proves the address) and one from its password. */
const personAt = async (domain: string) => {
  const email = `pat-${crypto.randomUUID().slice(0, 6)}@${domain}`;
  const created = await callJson<{ user: { id: string } }>("/api/auth/signup", {
    body: { email, password: "a-strong-password", displayName: "Pat" },
  });
  await call("/api/auth/magic-link", { body: { email } });
  const viaLink = await callJson<{ token: string }>("/api/auth/magic-link/verify", {
    body: { token: await capturedMagicToken(email) },
    headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36" },
  });
  // The first proof removed the password set at sign-up.
  const linkToken = viaLink.body.token;
  await call("/api/auth/password", { token: linkToken, body: { newPassword: "a-strong-password" } });
  const login = await callJson<{ token: string }>("/api/auth/login", {
    body: { email, password: "a-strong-password" },
  });
  return { id: created.body.user.id, email, passwordToken: login.body.token, linkToken };
};

describe("approved email domains", () => {
  it("lets admins approve only the company domain of their own proved address", async () => {
    const domain = companyDomain();
    const pat = await personAt(domain);
    const admin = { id: pat.id, email: pat.email, token: pat.linkToken };
    const workspace = await createWorkspace(admin);
    const path = `/api/workspaces/${workspace.slug}/domains`;
    const put = (domains: unknown, token = admin.token) => callJson(path, { method: "PUT", token, body: { domains } });

    expect((await put(["not a domain"])).body).toMatchObject({ error: "invalid_domain" });
    expect((await put(["gmail.com"])).body).toMatchObject({ error: "public_email_domain" });
    // Someone else's domain, and their own after a password sign-in, which proves nothing.
    const refused = { status: 403, body: { error: "domain_not_proved" } };
    expect(await put([companyDomain()])).toMatchObject(refused);
    expect(await put([domain], pat.passwordToken)).toMatchObject(refused);
    expect((await callJson(path, { token: admin.token })).body).toEqual({ domains: [] });
    expect((await put([`@${domain.toUpperCase()}`, domain])).body).toEqual({ domains: [domain] });
    expect((await callJson(path, { token: admin.token })).body).toEqual({ domains: [domain] });

    // Another admin, at another domain, may keep or remove an approved domain, and add their own.
    const other = await personAt(companyDomain());
    await addMember(workspace.slug, admin, { id: other.id, email: other.email, token: other.linkToken }, ROLE.ADMIN);
    expect((await put([domain], other.passwordToken)).status).toBe(200);
    const theirs = other.email.split("@")[1]!;
    expect((await put([domain, theirs], other.linkToken)).body).toEqual({ domains: [domain, theirs].toSorted() });
    expect((await put([theirs], other.passwordToken)).body).toEqual({ domains: [theirs] });

    const outsider = await signup("domainoutsider");
    expect((await put([domain], outsider.token)).status).toBe(403);
  });

  it("lets people at an approved domain join, once they proved the address", async () => {
    const domain = companyDomain();
    const owner = await personAt(domain);
    const admin = { id: owner.id, email: owner.email, token: owner.linkToken };
    const workspace = await createWorkspace(admin);
    const approved = await call(`/api/workspaces/${workspace.slug}/domains`, {
      method: "PUT",
      token: admin.token,
      body: { domains: [domain] },
    });
    expect(approved.status).toBe(200);
    const pat = await personAt(domain);
    const join = (token: string) => callJson(`/api/workspaces/${workspace.slug}/join`, { method: "POST", token });

    // A password sign-in does not prove the address: listed, but not allowed to join yet.
    const listed = await callJson<{ workspaces: { slug: string }[]; emailProved: boolean }>(
      "/api/users/me/joinable-workspaces",
      { token: pat.passwordToken }
    );
    expect(listed.body.workspaces.map((w) => w.slug)).toEqual([workspace.slug]);
    expect(listed.body.emailProved).toBe(false);
    expect((await join(pat.passwordToken)).body).toMatchObject({ error: "email_not_proved" });

    expect((await join(pat.linkToken)).status).toBe(201);
    const members = await callJson<{ members: { userId: string; role: number }[] }>(
      `/api/workspaces/${workspace.slug}/members`,
      { token: admin.token }
    );
    expect(members.body.members.find((m) => m.userId === pat.id)?.role).toBe(15);
    // Joined now, so no longer offered; someone at another domain never is.
    expect(
      (await callJson<{ workspaces: unknown[] }>("/api/users/me/joinable-workspaces", { token: pat.linkToken })).body
        .workspaces
    ).toEqual([]);
    const other = await personAt(companyDomain());
    expect((await join(other.linkToken)).body).toMatchObject({ error: "domain_not_approved" });
  });
});

describe("active sessions", () => {
  it("lists a person's own sessions by device and signs out others", async () => {
    const pat = await personAt(companyDomain());
    const list = async (token: string) =>
      (
        await callJson<{ sessions: { id: string; device: string; current: boolean }[] }>("/api/auth/sessions", {
          token,
        })
      ).body.sessions;

    const sessions = await list(pat.linkToken);
    expect(sessions).toHaveLength(2);
    expect(sessions.find((s) => s.current)?.device).toBe("Chrome on Windows");

    // Someone else's session cannot be signed out from here.
    const stranger = await signup("stranger");
    const other = sessions.find((s) => !s.current)!;
    expect((await call(`/api/auth/sessions/${other.id}`, { method: "DELETE", token: stranger.token })).status).toBe(
      404
    );

    expect((await call("/api/auth/sessions/revoke-others", { method: "POST", token: pat.linkToken })).status).toBe(204);
    expect((await list(pat.linkToken)).map((s) => s.current)).toEqual([true]);
  });

  it("names devices from the browser's description", () => {
    expect(describeDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605 Version/17 Safari/605")).toBe(
      "Safari on macOS"
    );
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0) Chrome/131 Safari/537 Edg/131")).toBe("Edge on Windows");
    expect(describeDevice("")).toBe("Unknown device");
  });
});
