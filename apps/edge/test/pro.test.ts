// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Incursion Pro (src/pro.ts): plan gates, access rules, and proving a domain by DNS.

import { runDurableObjectAlarm } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authStub, workspaceStub } from "../src/auth/stub";
import { addMember, call, callJson, createWorkspace, signup } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject } from "./sync-helpers";

const service = env.PRO as unknown as {
  end(workspaceId: string): Promise<void>;
  peopleOf(workspaceId: string): Promise<number | undefined>;
};
const OFFICE = { "cf-connecting-ip": "203.0.113.7" };
const HOME = { "cf-connecting-ip": "198.51.100.1" };

const workspaceOf = async () => {
  const owner = await signup("pro");
  const workspace = await createWorkspace(owner);
  return { owner, workspace, path: `/api/workspaces/${workspace.slug}` };
};

afterEach(() => vi.restoreAllMocks());

describe("Incursion Pro", () => {
  it("refuses every Pro setting without a license, but still lets an admin turn them off", async () => {
    const { owner, workspace, path } = await workspaceOf();
    await service.end(workspace.id);
    const pages = ["sso", "scim", "audit-log", "security-events"];
    const answers = await Promise.all(pages.map((page) => call(`${path}/${page}`, { token: owner.token })));
    expect(answers.map((answer) => answer.status)).toEqual([402, 402, 402, 402]);
    expect((await call(`${path}/sso`, { method: "DELETE", token: owner.token })).status).toBe(204);
    expect((await call(`${path}/scim`, { method: "DELETE", token: owner.token })).status).toBe(204);
    expect((await callJson(`${path}/plan`, { token: owner.token })).body).toMatchObject({
      available: true,
      features: [],
    });
  });

  it("sells the chosen plan for every member and admin, not guests, and keeps the number right each day", async () => {
    const { owner, workspace, path } = await workspaceOf();
    const [member, guest] = [await signup("pro-member"), await signup("pro-guest")];
    await addMember(workspace.slug, owner, member, 15);
    await addMember(workspace.slug, owner, guest, 5);
    const buy = (token: string) => callJson(`${path}/plan/billing`, { token, body: { plan: "business" } });
    expect((await buy(member.token)).status).toBe(403);
    expect(await buy(owner.token)).toMatchObject({ status: 200, body: { url: "https://pay.test/business/2" } });

    expect(await runDurableObjectAlarm(workspaceStub(env, workspace.id))).toBe(true);
    expect(await service.peopleOf(workspace.id)).toBe(2);
  });

  it("shuts out other addresses, over the API, sockets and MCP, but only from that workspace", async () => {
    const { owner, workspace, path } = await workspaceOf();
    const saved = await callJson(`${path}/access-policy`, {
      method: "PUT",
      token: owner.token,
      headers: OFFICE,
      body: { ip_ranges: ["203.0.113.7"], require_two_factor: false },
    });
    expect(saved).toMatchObject({ status: 200, body: { ip_ranges: ["203.0.113.7"], your_ip: "203.0.113.7" } });
    const from = (url: string, headers: Record<string, string>) => callJson(url, { token: owner.token, headers });
    expect((await from(`${path}/plan`, OFFICE)).status).toBe(200);
    expect(await from(`${path}/plan`, HOME)).toMatchObject({ status: 403, body: { error: "ip_not_allowed" } });
    // The slug is matched as the router matches it, so another spelling is no way around.
    expect((await from(`/api/workspaces/${workspace.slug.toUpperCase()}/plan`, HOME)).status).toBe(403);
    expect(
      (await from(`/api/workspaces/%${workspace.slug.charCodeAt(0).toString(16)}${workspace.slug.slice(1)}/plan`, HOME))
        .status
    ).toBe(403);
    const socket = await from(`/collaboration?workspaceSlug=${workspace.slug}`, { ...HOME, upgrade: "websocket" });
    expect(socket).toMatchObject({ status: 403, body: { error: "ip_not_allowed" } });
    const tool = await call("/api/v1/mcp", {
      method: "POST",
      token: owner.token,
      headers: { ...HOME, accept: "application/json, text/event-stream" },
      body: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_projects", arguments: { workspace_slug: workspace.slug } },
      },
    });
    expect(await tool.text()).toContain("ip_not_allowed");
    const other = await createWorkspace(owner);
    expect((await from(`/api/workspaces/${other.slug}/plan`, HOME)).status).toBe(200);
  });

  it("asks people without two-factor to set it up, and lets company sign-in through", async () => {
    const { owner, workspace, path } = await workspaceOf();
    await env.PRO!.setPolicy(workspace.id, { ip_ranges: [], require_two_factor: true }, { ip: "", twoFactor: true });
    await authStub(env).setAccessRules(workspace.id, true);
    expect((await callJson(`${path}/plan`, { token: owner.token })).body).toMatchObject({
      error: "two_factor_setup_required",
    });
    // Setting it up is on the person's own account, which stays open.
    expect((await call("/api/auth/two-factor", { token: owner.token })).status).toBe(200);
  });

  it("proves a domain only by its DNS record", async () => {
    const { owner, workspace, path } = await workspaceOf();
    const domain = `d-${crypto.randomUUID().slice(0, 8)}.test`;
    await authStub(env).setWorkspaceDomains(workspace.id, [domain], `a@${domain}`);
    let data = '"incursion-verify=someone-else"';
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ Answer: [{ type: 16, data }] }));
    const prove = () => callJson(`${path}/domains/proofs/${domain}`, { method: "POST", token: owner.token });
    const post = () => call(`${path}/domains/proofs/${domain}`, { method: "POST", token: owner.token });
    expect(await prove()).toMatchObject({ status: 409, body: { error: "record_not_found" } });
    data = `"incursion-verify=${workspace.id}"`;
    expect((await post()).status).toBe(204);
    expect(await authStub(env).provedDomains(workspace.id)).toEqual([domain]);
    // Removing the domain forgets the proof.
    await authStub(env).setWorkspaceDomains(workspace.id, [], null);
    expect(await authStub(env).provedDomains(workspace.id)).toEqual([]);
  });

  it("holds a move into a state with an approval step until an approver makes it, and asks them once", async () => {
    const p = await setupProject();
    const path = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/approvals`;
    const [done] = await p.sql("SELECT id FROM states WHERE project_id = ? AND state_group = 'completed'", p.projectId);
    const stateId = String(done!.id);
    const set = (token: string, approvers: string[]) =>
      callJson(`${path}/${stateId}`, { method: "PUT", token, body: { approvers } });
    expect((await set(p.member2.token, [p.member2.id])).status).toBe(403);
    // The project's creator is its admin.
    expect((await set(p.member.token, [p.guest.id])).status).toBe(400);
    expect((await set(p.member.token, [p.member.id])).status).toBe(200);
    const { itemId } = await p.createItem(p.member);
    const move = () => p.run(p.member2, op("work_item", "update", itemId, { state_id: stateId }));
    expectRejected(await move(), 403, "approval_required");
    expectRejected(await move(), 403, "approval_required");
    const asked = await p.sql("SELECT receiver_id FROM notifications WHERE field = 'approval' ORDER BY receiver_id");
    expect(asked.map((row) => row.receiver_id)).toEqual([p.member.id]);
    // Other edits go through, and so does the approver's move.
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { name: "Renamed" })));
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { state_id: stateId })));
    // Creating an item straight in the state is no way around it.
    expectRejected((await p.createItem(p.member2, { state_id: stateId })).result, 403, "approval_required");
    // Without the plan the step rests.
    await p.stub.setProFeatures([]);
    expectCommitted((await p.createItem(p.member2, { state_id: stateId })).result);
    expectRejected(
      await p.run(p.member, op("project", "update", p.projectId, { sla_hours: { high: 4 } })),
      402,
      "license_required"
    );
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { sla_hours: {} })));
  });

  it("applies a workspace role in every project, unless the project gives its own", async () => {
    const p = await setupProject();
    const put = (roles: unknown, token = p.admin.token) =>
      callJson(`/api/workspaces/${p.workspace.slug}/roles`, { method: "PUT", token, body: { roles } });
    const viewer = { id: "viewer", name: "Viewer", permissions: ["view_work"], members: [p.member2.id] };
    expect((await put([viewer], p.member.token)).status).toBe(403);
    expect((await put([{ ...viewer, members: [p.admin.id] }])).status).toBe(400);
    expect(await put([viewer])).toMatchObject({ status: 200, body: { roles: [viewer] } });
    expectRejected((await p.createItem(p.member2)).result, 403, "role_forbids_create_work");
    expectCommitted((await p.createItem(p.member)).result);
    expect((await put([])).status).toBe(200);
    expectCommitted((await p.createItem(p.member2)).result);
  });

  it("copies access rules to the caller's other workspaces, not to ones they only belong to", async () => {
    const { owner, path } = await workspaceOf();
    const mine = await createWorkspace(owner, "mine");
    const headers = OFFICE;
    const body = { ip_ranges: ["203.0.113.7"], require_two_factor: false };
    await call(`${path}/access-policy`, { method: "PUT", token: owner.token, headers, body });
    const copied = await callJson(`${path}/access-policy/copy`, { method: "POST", token: owner.token, headers });
    expect(copied).toMatchObject({ status: 200, body: { workspaces: [{ error: null }] } });
    expect((await call(`/api/workspaces/${mine.slug}/plan`, { token: owner.token, headers: HOME })).status).toBe(403);
  });
});
