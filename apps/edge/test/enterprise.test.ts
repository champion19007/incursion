// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Enterprise: SCIM 2.0 provisioning (index.ts /api/scim/v2).

import { describe, expect, it } from "vitest";
import { call, callJson, createWorkspace, signup } from "./helpers";

/** A workspace with an approved domain; its admin is the owner. */
const company = async () => {
  const owner = await signup("ssoowner");
  const workspace = await createWorkspace(owner);
  const domain = `acme-${crypto.randomUUID().slice(0, 8)}.test`;
  await call(`/api/workspaces/${workspace.slug}/domains`, {
    method: "PUT",
    token: owner.token,
    body: { domains: [domain] },
  });
  return { owner, workspace, domain };
};

describe("SCIM provisioning", () => {
  it("lets a directory add, find, deactivate and remove people with the workspace's token", async () => {
    const { owner, workspace, domain } = await company();
    const made = await callJson<{ url: string; token: string }>(`/api/workspaces/${workspace.slug}/scim`, {
      method: "POST",
      token: owner.token,
    });
    const base = new URL(made.body.url).pathname;
    const scim = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
      callJson<Record<string, unknown>>(`${base}${path}`, {
        origin: null,
        ...(init.method ? { method: init.method } : {}),
        ...(init.body ? { body: init.body } : {}),
        headers: { authorization: `Bearer ${init.token ?? made.body.token}` },
      });

    expect((await scim("/Users", { token: "wrong" })).status).toBe(401);
    expect((await scim("/ServiceProviderConfig")).body).toMatchObject({ patch: { supported: true } });

    const created = await scim("/Users", {
      method: "POST",
      body: { userName: `sam@${domain}`, name: { givenName: "Sam", familyName: "Ray" }, active: true },
    });
    expect(created.status).toBe(201);
    const id = String(created.body.id);
    expect(created.body).toMatchObject({ userName: `sam@${domain}`, active: true });
    expect((await scim("/Users", { method: "POST", body: { userName: `sam@${domain}` } })).status).toBe(409);

    const found = await scim(`/Users?filter=${encodeURIComponent(`userName eq "sam@${domain}"`)}`);
    expect(found.body).toMatchObject({ totalResults: 1 });

    const deactivated = await scim(`/Users/${id}`, {
      method: "PATCH",
      body: { Operations: [{ op: "replace", path: "active", value: false }] },
    });
    expect(deactivated.body).toMatchObject({ active: false });
    expect((await scim(`/Users?filter=${encodeURIComponent(`userName eq "sam@${domain}"`)}`)).body).toMatchObject({
      totalResults: 0,
    });
    expect((await scim(`/Users/${id}`)).body).toMatchObject({ active: false });

    // The workspace's last admin cannot be deactivated by the directory.
    expect(
      (
        await scim(`/Users/${owner.id}`, {
          method: "PATCH",
          body: { Operations: [{ op: "replace", value: { active: false } }] },
        })
      ).status
    ).toBe(409);

    // Turning SCIM off stops the token.
    await call(`/api/workspaces/${workspace.slug}/scim`, { method: "DELETE", token: owner.token });
    expect((await scim("/Users")).status).toBe(401);
  });
});
