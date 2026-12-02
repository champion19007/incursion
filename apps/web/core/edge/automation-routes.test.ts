/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> };
};

const setup = async () => {
  const edge = await createTestEdge();
  const project = await call(edge.context, "POST", "/api/workspaces/acme/projects/", {
    name: "Automation Project",
    identifier: "AUT",
  });
  const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
  return { ...edge, base, projectId: String(project.data.id) };
};

describe("automation browser routes", () => {
  it("lists empty rules, creates a rule, updates it, and deletes it", async () => {
    const { context, base, projectId } = await setup();

    // 1. Initially empty
    const initial = await call(context, "GET", `${base}/automation-rules`);
    expect(initial.status).toBe(200);
    expect(initial.data).toEqual([]);

    // 2. Create rule
    const created = await call(context, "POST", `${base}/automation-rules`, {
      name: "Auto-close parent",
      enabled: true,
      trigger: { event: "state_changed", to_state_group: "completed" },
      conditions: [{ condition: "all_siblings_done" }],
      actions: [{ action: "set_parent_state", state_group: "completed" }],
    });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({
      name: "Auto-close parent",
      enabled: true,
      project_id: projectId,
      trigger: { event: "state_changed", to_state_group: "completed" },
      conditions: [{ condition: "all_siblings_done" }],
      actions: [{ action: "set_parent_state", state_group: "completed" }],
    });
    const ruleId = String(created.data.id);

    // 3. List contains created rule
    const list = await call(context, "GET", `${base}/automation-rules`);
    expect(list.status).toBe(200);
    expect(Array.isArray(list.data) && (list.data as Array<Record<string, unknown>>).length).toBe(1);

    // 4. Update rule
    const updated = await call(context, "PATCH", `${base}/automation-rules/${ruleId}`, {
      name: "Updated Auto-close parent",
      enabled: false,
    });
    expect(updated.status).toBe(200);
    expect(updated.data).toMatchObject({
      id: ruleId,
      name: "Updated Auto-close parent",
      enabled: false,
    });

    // 5. Delete rule
    const deleted = await call(context, "DELETE", `${base}/automation-rules/${ruleId}`);
    expect(deleted.status).toBe(204);

    // 6. List is empty again
    const afterDelete = await call(context, "GET", `${base}/automation-rules`);
    expect(afterDelete.status).toBe(200);
    expect(afterDelete.data).toEqual([]);
  });

  it("fetches automation runs", async () => {
    const { context, base } = await setup();
    const runs = await call(context, "GET", `${base}/automation-runs`);
    expect(runs.status).toBe(200);
    expect(runs.data).toEqual([]);
  });

  it("enforces role permissions: member views but cannot edit; guest cannot view", async () => {
    const { context, base, projectId } = await setup();
    const copy = await context.copy("acme");

    // Create a rule as admin first
    const created = await call(context, "POST", `${base}/automation-rules`, {
      name: "Admin Rule",
      trigger: { event: "work_item_created" },
    });
    expect(created.status).toBe(201);
    const ruleId = String(created.data.id);

    // Demote Alice to member (role 15)
    await copy.query("UPDATE project_members SET role = 15 WHERE project_id = ?", [projectId]);

    // Member can view rules
    const memberList = await call(context, "GET", `${base}/automation-rules`);
    expect(memberList.status).toBe(200);
    expect(memberList.data).toHaveLength(1);

    // Member cannot create, update, or delete
    const memberCreate = await call(context, "POST", `${base}/automation-rules`, { name: "Illegal Rule" });
    expect(memberCreate.status).toBe(403);

    const memberUpdate = await call(context, "PATCH", `${base}/automation-rules/${ruleId}`, { name: "Hacked" });
    expect(memberUpdate.status).toBe(403);

    const memberDelete = await call(context, "DELETE", `${base}/automation-rules/${ruleId}`);
    expect(memberDelete.status).toBe(403);

    // Member can still view runs
    const memberRuns = await call(context, "GET", `${base}/automation-runs`);
    expect(memberRuns.status).toBe(200);

    // Demote Alice to guest (role 5)
    await copy.query("UPDATE project_members SET role = 5 WHERE project_id = ?", [projectId]);

    // Guest cannot view rules or runs
    const guestList = await call(context, "GET", `${base}/automation-rules`);
    expect(guestList.status).toBe(403);

    const guestRuns = await call(context, "GET", `${base}/automation-runs`);
    expect(guestRuns.status).toBe(403);
  });

  it("handles Digital PM config/run and Agent customize routes with admin checks", async () => {
    const { context, base, projectId } = await setup();
    const copy = await context.copy("acme");

    const state = await call(context, "GET", `${base}/digital-pm`);
    expect(state.status).toBe(200);
    expect(state.data.config).toMatchObject({ enabled: false, cadence: "daily" });

    const updated = await call(context, "PATCH", `${base}/digital-pm`, { enabled: true, autoCloseStaleDays: 21 });
    expect(updated.status).toBe(200);
    expect(updated.data.config).toMatchObject({ enabled: true, autoCloseStaleDays: 21 });

    const ran = await call(context, "POST", `${base}/digital-pm/run`, {});
    expect(ran.status).toBe(201);

    const drafted = await call(context, "POST", `${base}/automations/ai-customize`, {
      command: "Auto-close stale items after 14 days",
    });
    expect(drafted.status).toBe(201);
    expect(drafted.data.mode).toBe("rule");

    await copy.query("UPDATE project_members SET role = 15 WHERE project_id = ?", [projectId]);
    const memberDraft = await call(context, "POST", `${base}/automations/ai-customize`, {
      command: "Auto-close stale items",
    });
    expect(memberDraft.status).toBe(403);
  });
});
