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
import { addMember, call, callJson, createWorkspace, signup } from "./helpers";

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
    expect(results.filter((r) => r === "ok")).toHaveLength(20);
    expect(results.at(-1)).toBe("ai_resting");
    // Someone else still has their own allowance.
    expect(await auth.allowAiCall(crypto.randomUUID())).toBe("ok");
  });

  it("gives each workspace a free allowance on the built-in model, then asks for its own key", async () => {
    const auth = authStub(env);
    const workspaceId = crypto.randomUUID();
    const results = [];
    for (let n = 0; n < 51; n += 1)
      // oxlint-disable-next-line no-await-in-loop -- the count is the point; a new person each time skips the hourly cap
      results.push(await auth.allowAiCall(crypto.randomUUID(), workspaceId));
    expect(results.filter((r) => r === "ok")).toHaveLength(50);
    expect(results.at(-1)).toBe("ai_allowance_used");
    const allowance = await auth.aiAllowance(workspaceId);
    expect(allowance).toMatchObject({ used: 50, limit: 50 });
    expect(allowance.resets_at).toBeGreaterThan(Date.now() / 1000);
    // Another workspace is unaffected.
    expect(await auth.allowAiCall(crypto.randomUUID(), crypto.randomUUID())).toBe("ok");
  });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const own = (provider: "openai" | "gemini") => ({
  AI_OWN_KEY: { provider, model: `${provider}-model`, apiKey: "sk-test-0123456789abcdef" },
});

describe("a workspace's own AI key", () => {
  it("calls OpenAI and Gemini with the key, and names a bad or exhausted key", async () => {
    const sent: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
    let status = 200;
    const fetchFn = (async (url: string, init?: RequestInit) => {
      sent.push({
        url: String(url),
        auth: new Headers(init?.headers).get("authorization"),
        body: JSON.parse(String(init?.body)),
      });
      return status === 200 ? json({ choices: [{ message: { content: "Done" } }] }) : json({}, status);
    }) as typeof fetch;
    expect(await runAi(own("openai"), { system: "sys", prompt: "hi" }, { fetchFn })).toBe("Done");
    expect(sent[0]).toMatchObject({
      url: "https://api.openai.com/v1/chat/completions",
      auth: "Bearer sk-test-0123456789abcdef",
      body: { model: "openai-model", max_completion_tokens: 8000 },
    });
    expect(sent[0]!.body).not.toHaveProperty("temperature");
    await runAi(own("gemini"), { system: "sys", prompt: "hi" }, { fetchFn });
    expect(sent[1]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    // Gemini's compatibility layer documents max_tokens, not OpenAI's newer max_completion_tokens.
    expect(sent[1]!.body).toMatchObject({ max_tokens: 8000, reasoning_effort: "low" });
    expect(sent[1]!.body).not.toHaveProperty("max_completion_tokens");
    status = 401;
    await expect(runAi(own("openai"), { system: "s", prompt: "p" }, { fetchFn })).rejects.toMatchObject({
      code: "ai_key_invalid",
    });
    status = 429;
    await expect(runAi(own("gemini"), { system: "s", prompt: "p" }, { fetchFn })).rejects.toMatchObject({
      code: "ai_key_limited",
    });
    // A model name the provider does not know comes back as 404 (or 400): say so, not "could not reach".
    status = 404;
    await expect(runAi(own("openai"), { system: "s", prompt: "p" }, { fetchFn })).rejects.toMatchObject({
      code: "ai_model_invalid",
    });
  });

  it("calls Claude through the Anthropic SDK with server-side fallback", async () => {
    let sent: { url: string; headers: Headers; body: Record<string, unknown> } | undefined;
    let status = 200;
    const fetchFn = (async (url: string, init?: RequestInit) => {
      sent = { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
      if (status !== 200)
        return json({ type: "error", error: { type: "authentication_error", message: "bad" } }, status);
      return json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-5",
        content: [{ type: "text", text: "Plan ready" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 5, output_tokens: 2 },
      });
    }) as typeof fetch;
    const ai = {
      AI_OWN_KEY: { provider: "anthropic" as const, model: "claude-opus-5-5", apiKey: "sk-ant-test-0123456789" },
    };
    const history = [{ role: "assistant" as const, content: "Earlier answer" }];
    expect(await runAi(ai, { system: "Be brief", prompt: "hi", history }, { fetchFn })).toBe("Plan ready");
    expect(sent!.url).toContain("https://api.anthropic.com/v1/messages");
    expect(sent!.headers.get("authorization")).toBe("Bearer sk-ant-test-0123456789");
    expect(sent!.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(sent!.body).toMatchObject({
      model: "claude-opus-5-5",
      system: "Be brief",
      fallbacks: "default",
      output_config: { effort: "low" },
      // A conversation must open with the person, so a leading assistant turn is dropped.
      messages: [{ role: "user", content: "hi" }],
    });
    expect(sent!.body).not.toHaveProperty("temperature");
    status = 401;
    await expect(runAi(ai, { system: "s", prompt: "p" }, { fetchFn })).rejects.toMatchObject({
      code: "ai_key_invalid",
    });
  });

  it("still caps each person per hour with an own key, outside the free allowance", async () => {
    const auth = authStub(env);
    const person = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const results = [];
    for (let n = 0; n < 61; n += 1)
      // oxlint-disable-next-line no-await-in-loop -- the count is the point
      results.push(await auth.allowAiCall(person, workspaceId, true));
    expect(results.filter((r) => r === "ok")).toHaveLength(60);
    expect(results.at(-1)).toBe("ai_resting");
    expect((await auth.aiAllowance(workspaceId)).used).toBe(0);
  });

  it("lets admins save, change and remove the key, and never sends it back", async () => {
    const owner = await signup("aikeyowner");
    const workspace = await createWorkspace(owner, "aikey");
    const path = `/api/workspaces/${workspace.slug}/ai/settings`;
    const put = (body: Record<string, unknown>) => callJson(path, { method: "PUT", token: owner.token, body });
    const empty = await callJson(path, { token: owner.token });
    expect(empty.body).toMatchObject({ key: { configured: false }, allowance: { used: 0, limit: 50 } });
    expect((await put({ provider: "llama", api_key: "sk-test-0123456789abcdef" })).body).toMatchObject({
      error: "invalid_provider",
    });
    expect((await put({ provider: "openai", api_key: "short" })).body).toMatchObject({ error: "invalid_api_key" });
    expect((await put({ provider: "openai" })).body).toMatchObject({ error: "api_key_required" });

    const key = "sk-test-0123456789abcdefWXYZ";
    expect(
      (await call(path, { method: "PUT", token: owner.token, body: { provider: "openai", api_key: key } })).status
    ).toBe(204);
    const saved = await callJson(path, { token: owner.token });
    expect(saved.body).toMatchObject({
      key: { configured: true, provider: "openai", model: "gpt-6-luna", last4: "WXYZ" },
    });
    expect(JSON.stringify(saved.body)).not.toContain(key);
    expect(await authStub(env).aiKey(workspace.id)).toMatchObject({ provider: "openai", apiKey: key });
    // Members see which model answers, but only admins can open the settings.
    const status = await callJson(`/api/workspaces/${workspace.slug}/ai/status`, { token: owner.token });
    expect(status.body).toEqual({ available: true, model: "gpt-6-luna", provider: "openai" });
    const member = await signup("aikeymember");
    await addMember(workspace.slug, owner, member, 15);
    expect((await call(path, { token: member.token })).status).toBe(403);

    // A blank key keeps the old one; switching provider needs a new key.
    expect(
      (await call(path, { method: "PUT", token: owner.token, body: { provider: "openai", model: "gpt-6.2-sol" } }))
        .status
    ).toBe(204);
    expect(await authStub(env).aiKey(workspace.id)).toMatchObject({ model: "gpt-6.2-sol", apiKey: key });
    expect((await put({ provider: "anthropic" })).body).toMatchObject({ error: "api_key_required" });

    expect((await call(path, { method: "DELETE", token: owner.token })).status).toBe(204);
    expect((await callJson(path, { token: owner.token })).body).toMatchObject({ key: { configured: false } });
    expect(await authStub(env).aiKey(workspace.id)).toBeNull();
  });
});
