// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// The AI assistant route, Workers AI / AI_URL runner, validators, and workspace AI RPCs.

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { extractJsonFromAi, resolveAiEndpoint, runAi, runAiJson } from "../src/ai";
import {
  validateAutoTriage,
  validateDraftWorkItem,
  validateParsedNlFilter,
  validateSplitTasks,
} from "../src/ai-features";
import { authStub, workspaceStub } from "../src/auth/stub";
import type { TAiIntakeContext, TAiProjectContext } from "../src/workspace/ai-context";
import { callJson, createWorkspace, signup } from "./helpers";

const projectCtx: TAiProjectContext = {
  project: { id: "proj-1", name: "Core", identifier: "CORE" },
  role: 15,
  today: "2026-11-30",
  members: [
    { id: "u-priya", displayName: "Priya", email: "priya@example.com" },
    { id: "u-sunny", displayName: "Sunny", email: "sunny@example.com" },
  ],
  states: [
    { id: "s-backlog", name: "Backlog", state_group: "backlog", is_default: 1, is_triage: 0 },
    { id: "s-progress", name: "In Progress", state_group: "started", is_default: 0, is_triage: 0 },
    { id: "s-triage", name: "Triage", state_group: "triage", is_default: 0, is_triage: 1 },
  ],
  labels: [
    { id: "l-bug", name: "Bug", color: "#ef4444" },
    { id: "l-ui", name: "UI", color: "#3b82f6" },
  ],
  cycles: [{ id: "c-sprint-4", name: "Sprint 4", start_date: "2026-11-23", end_date: "2026-12-07" }],
  modules: [{ id: "m-auth", name: "Auth", status: "in-progress" }],
};

describe("AI assistant & runAi layer", () => {
  it("resolves OpenAI-compatible AI_URL endpoints and runs prompts with checked JSON validation", async () => {
    expect(resolveAiEndpoint("http://localhost:11434")).toBe("http://localhost:11434/v1/chat/completions");
    expect(resolveAiEndpoint("https://api.example.com/v1")).toBe("https://api.example.com/v1/chat/completions");
    expect(resolveAiEndpoint("http://localhost:11434/api/chat")).toBe("http://localhost:11434/api/chat");

    let sentHeaders: Record<string, string> | undefined;
    let sentBody = "";
    const mockFetch: typeof fetch = async (_input, init) => {
      sentHeaders = Object.fromEntries(new Headers(init?.headers).entries());
      sentBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '```json\n{"name":"Fix date picker","priority":"high"}\n```' } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const text = await runAi(
      { AI_URL: "http://127.0.0.1:11434", AI_MODEL: "qwen2.5", AI_API_KEY: "secret-key" },
      { system: "sys", prompt: "hello" },
      { fetchFn: mockFetch }
    );
    expect(text).toContain("Fix date picker");
    expect(sentHeaders?.authorization).toBe("Bearer secret-key");
    expect(JSON.parse(sentBody)).toMatchObject({ model: "qwen2.5", stream: false });

    const validated = await runAiJson(
      { AI_URL: "http://127.0.0.1:11434" },
      { system: "sys", prompt: "hello" },
      (raw) => {
        if (!raw || typeof raw !== "object" || typeof (raw as { name?: unknown }).name !== "string") return null;
        return raw as { name: string; priority: string };
      },
      { fetchFn: mockFetch }
    );
    expect(validated).toEqual({ name: "Fix date picker", priority: "high" });

    // Rejects invalid/unparseable AI JSON before returning.
    await expect(
      runAiJson({ AI_URL: "http://127.0.0.1:11434" }, { system: "sys", prompt: "bad" }, () => null, {
        fetchFn: mockFetch,
      })
    ).rejects.toMatchObject({ status: 502, code: "ai_invalid_response" });
    expect(() => extractJsonFromAi("not json at all")).toThrow();
  });

  it("validates drafted work items, auto-triage, NL filters, and sub-task splits against real IDs", () => {
    const draft = validateDraftWorkItem(projectCtx, {
      name: "Fix dark theme select contrast",
      description: "- Dropdown text unreadable in Firefox",
      priority: "HIGH",
      assignee_ids: ["Sunny", "unknown-id"],
      label_ids: ["UI", "nonexistent-label"],
      state_id: "s-triage", // triage state cannot be chosen directly
      cycle_id: "Sprint 4",
      target_date: "2026-12-05",
    });
    expect(draft).toEqual({
      name: "Fix dark theme select contrast",
      description_html: "<ul><li>Dropdown text unreadable in Firefox</li></ul>",
      priority: "high",
      assignee_ids: ["u-sunny"],
      label_ids: ["l-ui"],
      state_id: null,
      cycle_id: "c-sprint-4",
      target_date: "2026-12-05",
    });

    const intakeCtx: TAiIntakeContext = {
      project: projectCtx.project,
      intakeId: "in-1",
      intakeStatus: -2,
      existingDuplicateTo: null,
      item: {
        id: "w-new",
        sequence_id: 9,
        name: "Select dropdown unreadable",
        description_html: "",
        priority: "none",
        label_ids: [],
      },
      labels: projectCtx.labels,
      candidates: [{ id: "w-1", sequence_id: 2, name: "Fix select dropdown color" }],
    };
    const triage = validateAutoTriage(intakeCtx, {
      priority: "urgent",
      label_ids: ["Bug", "bogus"],
      duplicate_of_id: "CORE-2",
      reason: "Duplicates CORE-2.",
    });
    expect(triage).toEqual({
      priority: "urgent",
      label_ids: ["l-bug"],
      duplicate_of_id: "w-1",
      reason: "Duplicates CORE-2.",
    });

    const nlFilter = validateParsedNlFilter(projectCtx, "u-sunny", {
      assignee_ids: ["Priya", "unknown"],
      label_ids: ["Bug"],
      state_groups: ["backlog", "unstarted", "started", "invalid_group"],
      due_preset: "overdue",
      summary: "Priya's overdue bugs",
    });
    expect(nlFilter).toEqual({
      rich_filters: {
        and: [
          { state_group__in: "backlog,unstarted,started" },
          { assignee_id__in: "u-priya" },
          { label_id__in: "l-bug" },
          { target_date__range: "1970-01-01,2026-11-29" },
        ],
      },
      summary: "Priya's overdue bugs",
    });

    const split = validateSplitTasks({
      tasks: [
        { name: "Create DB index", description: "Add index on `parent_id`", priority: "high" },
        { name: "  ", priority: "low" },
      ],
    });
    expect(split).toEqual([
      { name: "Create DB index", description_html: "<p>Add index on `parent_id`</p>", priority: "high" },
    ]);
  });

  it("answers workspace members only, needs a prompt, and says so when AI is not set up", async () => {
    const ana = await signup("ana");
    const outsider = await signup("outsider");
    const workspace = await createWorkspace(ana);
    const path = `/api/workspaces/${workspace.slug}/ai`;
    expect((await callJson(path, { token: outsider.token, body: { prompt: "hi" } })).status).toBe(403);
    expect(await callJson(path, { token: ana.token, body: { prompt: "  " } })).toMatchObject({
      status: 400,
      body: { error: "prompt_required" },
    });
    expect(await callJson(path, { token: ana.token, body: { prompt: "Write a summary" } })).toMatchObject({
      status: 503,
      body: { error: "ai_unavailable" },
    });
    expect(await callJson(`/api/workspaces/${workspace.slug}/ai/status`, { token: ana.token })).toMatchObject({
      status: 200,
      body: { available: false },
    });
  });

  it("runs WorkspaceDO intake triage, sub-item splits, and project/cycle recap contexts safely", async () => {
    const ana = await signup("ana");
    const outsider = await signup("outsider");
    const workspace = await createWorkspace(ana);
    const stub = workspaceStub(env, workspace.id);
    const projectId = crypto.randomUUID();
    const labelId = crypto.randomUUID();
    const existingItemId = crypto.randomUUID();
    const intakeItemWorkId = crypto.randomUUID();
    const intakeId = crypto.randomUUID();
    const cycleId = crypto.randomUUID();

    const submit = async (
      actorId: string,
      entity: "project" | "label" | "cycle" | "work_item" | "intake_item",
      entityId: string,
      fields: Record<string, unknown>
    ) => {
      const needsProjectId = entity === "label" || entity === "cycle" || entity === "work_item";
      const res = await stub.submit(actorId, {
        id: crypto.randomUUID(),
        clientId: "test",
        type: "create",
        entity,
        entityId,
        fields: needsProjectId ? { project_id: projectId, ...fields } : fields,
        ts: Date.now(),
      });
      // The whole result, so a rejection shows its reason.
      expect(res).toMatchObject({ kind: "committed" });
    };

    await submit(ana.id, "project", projectId, { name: "Alpha", identifier: "ALF", inbox_view: 1 });
    await submit(ana.id, "label", labelId, { name: "Bug", color: "#ef4444" });
    await submit(ana.id, "cycle", cycleId, {
      name: "Cycle 1",
      // Relative to today: a work item can't join a cycle that has already ended.
      start_date: new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10),
      end_date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    });
    await submit(ana.id, "work_item", existingItemId, { name: "Existing issue", cycle_id: cycleId });
    await submit(ana.id, "work_item", intakeItemWorkId, { name: "Incoming bug", priority: "none" });
    await submit(ana.id, "intake_item", intakeId, { work_item_id: intakeItemWorkId, source: "IN_APP" });

    // Non-members cannot trigger project AI endpoints.
    expect(
      (
        await callJson(`/api/workspaces/${workspace.slug}/projects/${projectId}/ai/draft-work-item`, {
          token: outsider.token,
          body: { prompt: "test" },
        })
      ).status
    ).toBe(403);

    const applied = await stub.applyAutoTriage(ana.id, projectId, intakeItemWorkId, {
      priority: "high",
      label_ids: [labelId],
      duplicate_of_id: existingItemId,
      reason: "Matches ALF-1",
    });
    expect(applied).toMatchObject({
      ok: true,
      value: { priority: "high", addedLabelIds: [labelId], duplicateOfId: existingItemId },
    });

    // Split confirmed sub-tasks through the HTTP route without another AI call.
    const splitRes = await callJson<{ created: { items: { key: string; name: string }[] } }>(
      `/api/workspaces/${workspace.slug}/projects/${projectId}/work-items/${existingItemId}/ai/split`,
      {
        token: ana.token,
        body: {
          tasks: [
            { name: "Write migration", description: "Add column", priority: "high" },
            { name: "Update UI", description: "Render replies", priority: "medium" },
          ],
        },
      }
    );
    expect(splitRes.status).toBe(200);
    expect(splitRes.body.created.items).toHaveLength(2);
    expect(splitRes.body.created.items[0]!.name).toBe("Write migration");

    const recap = await stub.aiWeeklyRecapContext(ana.id, projectId);
    expect(recap.ok).toBe(true);
    if (recap.ok) expect(recap.value.stats.createdThisWeek).toBeGreaterThanOrEqual(3);

    const wrapUp = await stub.aiCycleWrapUpContext(ana.id, projectId, cycleId);
    expect(wrapUp.ok).toBe(true);
    if (wrapUp.ok) expect(wrapUp.value.stats.totalItems).toBe(1);
  });

  it("allows 20 requests an hour per person, so one person cannot use up the day", async () => {
    const auth = authStub(env);
    const person = crypto.randomUUID();
    const results = [];
    for (let n = 0; n < 21; n += 1)
      // oxlint-disable-next-line no-await-in-loop -- the count is the point
      results.push(await auth.allowAiCall(person));
    expect(results.filter(Boolean)).toHaveLength(20);
    expect(results.at(-1)).toBe(false);
    // Someone else still has their own allowance.
    expect(await auth.allowAiCall(crypto.randomUUID())).toBe(true);
  });
});
