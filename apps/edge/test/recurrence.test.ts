// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Recurring work items: natural-language schedule parsing and WorkspaceDO execution.

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { TSnapshot } from "@incursion/edge-sync";
import { workspaceStub } from "../src/auth/stub";
import { computeNextRunAt, parseRecurrenceText } from "../src/workspace/sync/recurrence";
import { createWorkspace, signup } from "./helpers";

describe("recurring work items", () => {
  it("parses natural-language schedules and steps dates without month overflow", () => {
    const baseSec = Math.floor(Date.UTC(2026, 10, 30, 8, 0, 0) / 1000); // Mon Nov 30 2026 08:00 UTC
    const mon = parseRecurrenceText("every Monday: standup notes", baseSec);
    expect(mon).toMatchObject({
      name: "standup notes",
      frequency: "weekly",
      interval: 1,
      day_of_week: 1,
    });
    expect(mon!.next_run_at).toBe(Math.floor(Date.UTC(2026, 10, 30, 9, 0, 0) / 1000));

    const daily = parseRecurrenceText("daily: check intake queue", baseSec);
    expect(daily).toMatchObject({ name: "check intake queue", frequency: "daily", interval: 1 });

    // Clamps day 31 in Jan -> Feb 28 cleanly.
    const jan31 = Math.floor(Date.UTC(2026, 0, 31, 10, 0, 0) / 1000);
    const nextFeb = computeNextRunAt({ frequency: "monthly", interval: 1, day_of_week: null, day_of_month: 31 }, jan31);
    expect(new Date(nextFeb * 1000).toISOString().slice(0, 10)).toBe("2026-02-28");
  });

  it("creates due recurring work items inside WorkspaceDO and advances next_run_at", async () => {
    const ana = await signup("ana");
    const ws = await createWorkspace(ana);
    const stub = workspaceStub(env, ws.id);
    const projectId = crypto.randomUUID();
    const ruleId = crypto.randomUUID();

    await stub.submit(ana.id, {
      id: crypto.randomUUID(),
      clientId: "test",
      type: "create",
      entity: "project",
      entityId: projectId,
      fields: { name: "Ops", identifier: "OPS" },
      ts: Date.now(),
    });

    const pastRunAt = Math.floor(Date.now() / 1000) - 60;
    const createdRule = await stub.submit(ana.id, {
      id: crypto.randomUUID(),
      clientId: "test",
      type: "create",
      entity: "recurring_work_item",
      entityId: ruleId,
      fields: {
        project_id: projectId,
        name: "Standup notes",
        priority: "medium",
        frequency: "weekly",
        interval: 1,
        day_of_week: 1,
        next_run_at: pastRunAt,
      },
      ts: Date.now(),
    });
    expect(createdRule.kind).toBe("committed");

    await stub.runRecurring();

    const snapRes = await stub.snapshot(ana.id);
    expect(snapRes.ok).toBe(true);
    const snap = (snapRes as unknown as { ok: true; value: TSnapshot }).value;
    const items = snap.entities.work_item ?? [];
    expect(items.some((w) => w.name === "Standup notes" && w.priority === "medium")).toBe(true);
    const rule = (snap.entities.recurring_work_item ?? []).find((r) => r.id === ruleId);
    expect(Number(rule?.next_run_at)).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(rule?.last_run_at).not.toBeNull();
  });
});
