// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Initiatives and the roadmap (workspace-do.ts listInitiatives, saveInitiative, deleteInitiative).

import { describe, expect, it } from "vitest";
import { call, callJson } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

type TList = {
  initiatives: { id: string; name: string; status: string; module_ids: string[]; done: number; total: number }[];
  modules: { id: string; name: string; identifier: string; done: number; total: number }[];
};

const setup = async () => {
  const p = await setupProject();
  const moduleId = uuid();
  expectCommitted(
    await p.run(
      p.member,
      op("module", "create", moduleId, { project_id: p.projectId, name: "Payments", target_date: "2027-01-31" })
    )
  );
  const path = `/api/workspaces/${p.workspace.slug}/initiatives`;
  const list = async (token: string) => (await callJson<TList>(path, { token })).body;
  return { ...p, moduleId, path, list };
};

describe("initiatives", () => {
  it("groups modules under a goal with an owner, status, date and progress", async () => {
    const p = await setup();
    const { itemId: open } = await p.createItem(p.member, { name: "Card form", module_ids: [p.moduleId] });
    const { itemId: done } = await p.createItem(p.member, { name: "Receipts", module_ids: [p.moduleId] });
    const states = await p.sql("SELECT id FROM states WHERE project_id = ? AND state_group = 'completed'", p.projectId);
    expectCommitted(await p.run(p.member, op("work_item", "update", done, { state_id: states[0]!.id })));
    void open;

    const created = await callJson<{ id: string }>(p.path, {
      token: p.member.token,
      body: { name: "Launch billing", status: "active", target_date: "2027-02-01", module_ids: [p.moduleId] },
    });
    expect(created.status).toBe(201);
    const listed = await p.list(p.member.token);
    expect(listed.initiatives).toEqual([
      expect.objectContaining({
        name: "Launch billing",
        status: "active",
        module_ids: [p.moduleId],
        done: 1,
        total: 2,
        created_at: expect.any(Number),
        updated_at: expect.any(Number),
      }),
    ]);
    expect(listed.modules.map((m) => m.name)).toEqual(["Payments"]);

    // Bad values are refused.
    const patch = (body: Record<string, unknown>) =>
      callJson(`${p.path}/${created.body.id}`, { method: "PATCH", token: p.member.token, body });
    expect((await patch({ status: "someday" })).body).toMatchObject({ error: "invalid_status" });
    expect((await patch({ target_date: "next week" })).body).toMatchObject({ error: "invalid_target_date" });
    expect((await patch({ module_ids: [uuid()] })).body).toMatchObject({ error: "module_not_found" });
    expect((await patch({ status: "completed" })).status).toBe(200);
  });

  it("counts a module's items without cancelled or archived ones, and an empty module as 0 of 0", async () => {
    const p = await setup();
    const emptyId = uuid();
    expectCommitted(await p.run(p.member, op("module", "create", emptyId, { project_id: p.projectId, name: "Later" })));
    const inGroup = async (group: string) =>
      String(
        (await p.sql("SELECT id FROM states WHERE project_id = ? AND state_group = ?", p.projectId, group))[0]!.id
      );
    const add = async (fields: Record<string, unknown> = {}) =>
      (await p.createItem(p.member, { name: "Item", module_ids: [p.moduleId], ...fields })).itemId;
    await add();
    await add({ state_id: await inGroup("completed") });
    await add({ state_id: await inGroup("cancelled") });
    await p.sql("UPDATE work_items SET archived_at = 1 WHERE id = ?", await add());
    await add({ module_ids: [] });

    const { modules } = await p.list(p.member.token);
    expect(Object.fromEntries(modules.map((m) => [m.name, [m.done, m.total]]))).toEqual({
      Payments: [1, 2],
      Later: [0, 0],
    });
  });

  it("shows modules only to people in their project, and keeps guests out", async () => {
    const p = await setup();
    await callJson(p.path, { token: p.member.token, body: { name: "Goal", module_ids: [p.moduleId] } });
    // The workspace admin is not in the project: sees the initiative, not the module inside it.
    const admin = await p.list(p.admin.token);
    expect(admin.initiatives[0]!.module_ids).toEqual([]);
    expect(admin.modules).toEqual([]);
    expect((await call(p.path, { token: p.guest.token })).status).toBe(403);
  });

  it("lets only the creator or an admin delete one", async () => {
    const p = await setup();
    const { body } = await callJson<{ id: string }>(p.path, { token: p.member.token, body: { name: "Goal" } });
    const remove = (token: string) => call(`${p.path}/${body.id}`, { method: "DELETE", token });
    expect((await remove(p.member2.token)).status).toBe(403);
    expect((await remove(p.admin.token)).status).toBe(204);
    expect((await p.list(p.member.token)).initiatives).toEqual([]);
  });

  it("keeps health updates, newest first, and milestones that can be ticked off", async () => {
    const p = await setup();
    const { body } = await callJson<{ id: string }>(p.path, { token: p.member.token, body: { name: "Goal" } });
    const base = `${p.path}/${body.id}`;
    expect((await callJson(`${base}/updates`, { token: p.member.token, body: { health: "fine" } })).body).toMatchObject(
      {
        error: "invalid_health",
      }
    );
    await callJson(`${base}/updates`, { token: p.member.token, body: { health: "on_track", body: "Kickoff done" } });
    await callJson(`${base}/updates`, { token: p.member2.token, body: { health: "at_risk", body: "Vendor late" } });
    const updates = await callJson<{ updates: { health: string; body: string }[] }>(`${base}/updates`, {
      token: p.member.token,
    });
    expect(updates.body.updates.map((u) => u.health)).toEqual(["at_risk", "on_track"]);

    const milestone = await callJson<{ id: string }>(`${base}/milestones`, {
      token: p.member.token,
      body: { name: "Beta", target_date: "2027-01-15" },
    });
    expect(milestone.status).toBe(201);
    await callJson(`${base}/milestones/${milestone.body.id}`, {
      method: "PATCH",
      token: p.member.token,
      body: { done: true },
    });

    const listed = (await p.list(p.member.token)).initiatives[0] as unknown as {
      latest_update: { health: string; body: string };
      milestones: { name: string; done: number }[];
    };
    expect(listed.latest_update).toMatchObject({ health: "at_risk", body: "Vendor late" });
    expect(listed.milestones).toEqual([expect.objectContaining({ name: "Beta", done: 1 })]);
    expect((await call(`${base}/updates`, { token: p.guest.token })).status).toBe(403);
  });

  it("links epics (agile items of kind epic) and refuses anything else", async () => {
    const p = await setup();
    const { itemId: epicId } = await p.createItem(p.member, { name: "Checkout" });
    const { itemId: storyId } = await p.createItem(p.member, { name: "Card form" });
    expectCommitted(await p.run(p.member, op("agile_item", "create", epicId, { version: 0, kind: "epic" })));
    const created = await callJson<{ id: string }>(p.path, {
      token: p.member.token,
      body: { name: "Faster checkout", epic_ids: [epicId] },
    });
    expect(created.status).toBe(201);
    expect((await p.list(p.member.token)).initiatives).toEqual([expect.objectContaining({ epic_ids: [epicId] })]);
    const refused = await callJson(`${p.path}/${created.body.id}`, {
      method: "PATCH",
      token: p.member.token,
      body: { epic_ids: [storyId] },
    });
    expect(refused.body).toMatchObject({ error: "epic_not_found" });
    await callJson(`${p.path}/${created.body.id}`, { method: "PATCH", token: p.member.token, body: { epic_ids: [] } });
    expect((await p.list(p.member.token)).initiatives[0]).toMatchObject({ epic_ids: [] });
  });
});
