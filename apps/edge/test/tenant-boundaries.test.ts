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

  it("REST v1 writes tell someone outside the workspace nothing about which projects exist", async () => {
    const p = await setupProject();
    const stranger = await signup("rest-stranger");
    const v1 = `/api/v1/workspaces/${p.workspace.slug}/projects`;
    const statuses = async (path: (project: string) => string, method: string) =>
      Promise.all(
        ["ALP", "NOPE"].map(
          async (project) => (await call(path(project), { method, token: stranger.token, body: { name: "x" } })).status
        )
      );
    const pairs = await Promise.all(
      (
        [
          [(project: string) => `${v1}/${project}`, "PATCH"],
          [(project: string) => `${v1}/${project}/work-items`, "POST"],
          [(project: string) => `${v1}/${project}/labels`, "POST"],
          [(project: string) => `${v1}/${project}/members`, "POST"],
        ] as const
      ).map(([path, method]) => statuses(path, method))
    );
    for (const [real, missing] of pairs) expect(real).toBe(missing);
  });

  it("REST v1 updates refuse a row that is not in the project or work item of the path", async () => {
    const p = await setupProject();
    const v1 = `/api/v1/workspaces/${p.workspace.slug}/projects`;
    const betaId = uuid();
    expectCommitted(await p.run(p.member, op("project", "create", betaId, { name: "Beta", identifier: "BET" })));
    const label = await callJson<{ id: string }>(`${v1}/ALP/labels`, {
      token: p.member.token,
      body: { name: "bug", color: "#ff0000" },
    });
    expect(label.status).toBe(201);
    expect(
      (await call(`${v1}/BET/labels/${label.body.id}`, { method: "PATCH", token: p.member.token, body: { name: "x" } }))
        .status
    ).toBe(404);
    expect((await call(`${v1}/BET/labels/${label.body.id}`, { method: "DELETE", token: p.member.token })).status).toBe(
      404
    );

    const { itemId } = await p.createItem(p.member);
    const { itemId: otherItem } = await p.createItem(p.member);
    const comment = await callJson<{ id: string }>(`${v1}/ALP/work-items/${itemId}/comments`, {
      token: p.member.token,
      body: { comment_html: "<p>hi</p>" },
    });
    expect(comment.status).toBe(201);
    const wrongItem = `${v1}/ALP/work-items/${otherItem}/comments/${comment.body.id}`;
    expect(
      (await call(wrongItem, { method: "PATCH", token: p.member.token, body: { comment_html: "x" } })).status
    ).toBe(404);
    expect((await call(wrongItem, { method: "DELETE", token: p.member.token })).status).toBe(404);
    // The right path still works.
    const right = `${v1}/ALP/work-items/${itemId}/comments/${comment.body.id}`;
    expect((await call(right, { method: "PATCH", token: p.member.token, body: { comment_html: "y" } })).status).toBe(
      200
    );
  });

  it("an attachment's file opens only for people who can see its work item", async () => {
    const p = await setupProject();
    const files = `/api/workspaces/${p.workspace.slug}/files`;
    const upload = async (query: string) => {
      const response = await call(`${files}/upload?name=notes.txt${query}`, {
        method: "PUT",
        raw: "secret notes",
        token: p.member.token,
        headers: { "content-type": "text/plain", "content-length": "12" },
      });
      return ((await response.json()) as { key: string }).key;
    };
    const key = await upload("");
    const { itemId } = await p.createItem(p.member);
    expectCommitted(
      await p.run(
        p.member,
        op("work_item_attachment", "create", uuid(), {
          work_item_id: itemId,
          file_key: key,
          name: "notes.txt",
          size: 12,
          content_type: "text/plain",
        })
      )
    );
    const open = (token: string, fileKey = key) => call(`${files}/open?key=${encodeURIComponent(fileKey)}`, { token });
    const presign = (token: string) => call(`${files}/download-url?key=${encodeURIComponent(key)}`, { token });

    expect((await open(p.member2.token)).status).toBe(200);
    // A project guest who may see only their own items, and a workspace member outside the project.
    const refused = await Promise.all([p.guest, p.outsider].flatMap((user) => [open(user.token), presign(user.token)]));
    expect(refused.map((response) => response.status)).toEqual([404, 404, 404, 404]);
    // A key with no attachment row is not served either (the daily clean-up removes those files).
    expect((await open(p.member.token, await upload(""))).status).toBe(404);
    // Images inside documents have no row; any member may open them, as before.
    expect((await open(p.outsider.token, await upload("&kind=editor"))).status).toBe(200);
  });

  it("a workspace's SCIM token cannot read or sign out accounts outside the workspace", async () => {
    const owner = await signup("scim-owner");
    const workspace = await createWorkspace(owner, "scimbound");
    await authStub(env).setWorkspaceDomains(workspace.id, ["scimbound.test"], "owner@scimbound.test");
    await authStub(env).proveDomain(workspace.id, "scimbound.test");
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
      userName: `later-${uuid().slice(0, 8)}@scimbound.test`,
      active: false,
    });
    expect(inactive.status).toBe(201);
    const activated = await scim(`/Users/${String(inactive.body.id)}`, "PUT", { active: true });
    expect(activated.body).toMatchObject({ active: true });
  });
});
