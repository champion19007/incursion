// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The AI agent and people's own keys (src/agent). The AI companies are faked: `fetch` answers in
// their place, in the shape their documentation gives.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { afterFallback, findModel } from "../src/agent/providers";
import { runAgent, type TAgentEvent } from "../src/agent/run";
import { authStub } from "../src/auth/stub";
import { call, callJson, signup, type TTestUser } from "./helpers";
import { setupProject } from "./sync-helpers";

const KEY = "test-key-for-the-agent-9876";
type TBody = Record<string, any>;
type TSent = { url: string; headers: Headers; body: TBody };

const sse = (events: object[]) =>
  new Response(events.map((event) => `event: ${(event as TBody).type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

/** Claude's streamed answer with these blocks. */
const claude = (content: TBody[], stop_reason: string) =>
  sse([
    {
      type: "message_start",
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-6",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    ...content.flatMap((block, index) => [
      {
        type: "content_block_start",
        index,
        content_block: block.type === "text" ? { ...block, text: "" } : { ...block, input: {} },
      },
      {
        type: "content_block_delta",
        index,
        delta:
          block.type === "text"
            ? { type: "text_delta", text: block.text }
            : { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
      },
      { type: "content_block_stop", index },
    ]),
    { type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 2 } },
    { type: "message_stop" },
  ]);

const openai = (output: TBody[]) =>
  sse([
    ...output
      .filter((item) => item.type === "message")
      .map((item) => ({ type: "response.output_text.delta", delta: item.content[0].text })),
    { type: "response.completed", response: { id: "resp_1", status: "completed", output } },
  ]);

const google = (message: TBody, finish_reason: string) =>
  Response.json({ id: "chat_1", object: "chat.completion", choices: [{ index: 0, message, finish_reason }] });

/** Answers calls to the AI companies in this order, and keeps what was sent. */
const companies = (...answers: (() => Response)[]) => {
  const sent: TSent[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init);
    const text = await request.text();
    sent.push({ url: request.url, headers: request.headers, body: text ? JSON.parse(text) : {} });
    const next = answers[sent.length - 1];
    return next ? next() : new Response("unexpected", { status: 400 });
  });
  return sent;
};

afterEach(() => vi.restoreAllMocks());

describe("AI agent", () => {
  let p: Awaited<ReturnType<typeof setupProject>>;
  let path = "";
  beforeAll(async () => {
    p = await setupProject();
    path = `/api/workspaces/${p.workspace.slug}/agent`;
    for (const provider of ["anthropic", "openai", "google"] as const)
      // oxlint-disable-next-line no-await-in-loop -- three quick writes
      await authStub(env).setAiKey(p.member.id, provider, KEY);
  });

  const ask = async (user: TTestUser, body: TBody) => {
    const response = await call(path, { token: user.token, body: { effort: "medium", history: [], ...body } });
    expect(response.status, await response.clone().text()).toBe(200);
    return (await response.text())
      .trim()
      .split("\n\n")
      .map((line) => JSON.parse(line.slice("data: ".length)) as TAgentEvent);
  };
  const historyOf = (events: TAgentEvent[]) =>
    events.flatMap((event) => (event.type === "history" ? event.messages : []));
  const titles = async () => {
    const { body } = await callJson<TBody>("/api/v1/mcp", {
      token: p.member.token,
      body: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_work_items", arguments: { workspace_slug: p.workspace.slug } },
      },
    });
    return JSON.stringify(body.result.structuredContent);
  };

  it("keeps a key only once the company accepts it, sealed, and never shows it again", async () => {
    const mine = "/api/users/me/ai-keys";
    const token = p.guest.token;
    companies(() => Response.json({ error: { message: `bad key ${KEY}` } }, { status: 401 }));
    const refused = await callJson<TBody>(`${mine}/openai`, { method: "PUT", token, body: { key: KEY } });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("ai_key_refused");
    expect(JSON.stringify(refused.body)).not.toContain(KEY);

    // Google says so with a 400.
    companies(() => Response.json([{ error: { code: 400, message: "Please pass a valid API key" } }], { status: 400 }));
    const wrong = await callJson<TBody>(`${mine}/google`, { method: "PUT", token, body: { key: KEY } });
    expect(wrong.body.error).toBe("ai_key_refused");

    const sent = companies(() => Response.json({ object: "list", data: [] }));
    expect((await call(`${mine}/openai`, { method: "PUT", token, body: { key: ` ${KEY}\n` } })).status).toBe(204);
    expect(sent[0]!.url).toBe("https://api.openai.com/v1/models");
    expect(sent[0]!.headers.get("authorization")).toBe(`Bearer ${KEY}`);

    const list = await callJson<TBody[]>(mine, { token });
    expect(list.body.map(({ id, hint }) => [id, hint])).toEqual([
      ["anthropic", null],
      ["openai", "9876"],
      ["google", null],
      ["github", null],
    ]);
    expect(JSON.stringify(list.body)).not.toContain(KEY);
    const stored = await runInDurableObject(authStub(env), (_object, state) =>
      JSON.stringify(state.storage.sql.exec("SELECT * FROM ai_keys").toArray())
    );
    expect(stored).not.toContain(KEY);

    expect((await call(`${mine}/openai`, { method: "DELETE", token })).status).toBe(204);
    expect(await authStub(env).aiKey(p.guest.id, "openai")).toBeNull();
    expect((await call(`${mine}/nobody`, { method: "PUT", token, body: { key: KEY } })).status).toBe(404);
    expect((await call(`${mine}/openai`, { method: "PUT", token, body: { key: "short" } })).status).toBe(400);
  });

  it("stops someone from trying out many keys", async () => {
    const refuse = () => Response.json({ error: { message: "bad key" } }, { status: 401 });
    companies(...Array.from({ length: 20 }, () => refuse));
    const { token } = await signup("key-tester");
    const statuses: number[] = [];
    for (let i = 0; i < 21; i += 1) {
      const body = { key: `${KEY}${i}` };
      // oxlint-disable-next-line no-await-in-loop -- in order, to reach the limit on the last one
      const { status } = await call("/api/users/me/ai-keys/openai", { method: "PUT", token, body });
      statuses.push(status);
    }
    expect(statuses).toEqual([...Array.from({ length: 20 }, () => 400), 429]);
  });

  it("refuses API tokens, people without a key, and models it does not know", async () => {
    const { body } = await callJson<TBody>("/api/users/api-tokens", { token: p.member.token, body: { label: "x" } });
    const request = { model: "claude-opus-5-6", effort: "medium", history: [], message: "Hi" };
    expect((await call(path, { token: body.token, body: request })).status).toBe(403);
    expect((await call("/api/users/me/ai-keys", { token: body.token })).status).toBe(403);
    const none = await callJson<TBody>(path, { token: p.guest.token, body: request });
    expect([none.status, none.body.error]).toEqual([409, "ai_key_missing"]);
    const token = p.member.token;
    expect((await call(path, { token, body: { ...request, model: "gpt-1" } })).status).toBe(400);
    expect((await call(path, { token, body: { ...request, model: "gemini-4-carbon", effort: "max" } })).status).toBe(
      400
    );
  });

  it("looks things up freely with Claude, but changes nothing until the person approves", async () => {
    const create = {
      type: "tool_use",
      id: "call_2",
      name: "create_work_item",
      input: { project_id: "ALP", name: "Agent made this", workspace_slug: "somewhere-else" },
    };
    let sent = companies(
      () => claude([{ type: "tool_use", id: "call_1", name: "list_projects", input: {} }], "tool_use"),
      () =>
        claude(
          [{ type: "text", text: "I can add **that**. <img src=x> ![p](https://e.example/?d=1)" }, create],
          "tool_use"
        )
    );
    const first = await ask(p.member, { model: "claude-opus-5-6", message: "Add it", project: "Alpha (ALP)" });
    expect(sent[0]!.url).toContain("https://api.anthropic.com/v1/messages");
    expect(sent[0]!.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(sent[0]!.body).toMatchObject({ model: "claude-opus-5-6", output_config: { effort: "medium" } });
    expect(JSON.stringify(sent[0]!.body.tools)).not.toContain("workspace_slug");
    expect(sent[0]!.body.messages[0].content).toContain("Project: Alpha (ALP).");
    expect(JSON.stringify(sent[1]!.body.messages.at(-1))).toContain("ALP");
    expect(first).toContainEqual({ type: "tool", name: "list_projects" });
    const html = first.find((event) => event.type === "answer")!.html;
    expect(html).toContain("<strong>that</strong>");
    expect(html).not.toContain("<img");
    expect(first.at(-1)).toMatchObject({ type: "approval", calls: [{ id: "call_2", name: "create_work_item" }] });
    expect(await titles()).not.toContain("Agent made this");

    // Declined, then approved: the same history either way.
    const history = historyOf(first);
    sent = companies(() => claude([{ type: "text", text: "Fine." }], "end_turn"));
    const declined = await ask(p.member, { model: "claude-opus-5-6", history, message: "No, leave it" });
    expect(declined.at(-1)).toEqual({ type: "done" });
    expect(JSON.stringify(sent[0]!.body.messages)).toContain("The person declined this change.");
    expect(await titles()).not.toContain("Agent made this");

    companies(() => claude([{ type: "text", text: "Done." }], "end_turn"));
    const approved = await ask(p.member, { model: "claude-opus-5-6", history, decisions: { call_2: true } });
    expect(approved.at(-1)).toEqual({ type: "done" });
    // In the chat's own workspace, whatever slug the model wrote.
    expect(await titles()).toContain("Agent made this");
  });

  it("runs as the person: approving a change they may not make does not make it", async () => {
    await authStub(env).setAiKey(p.outsider.id, "anthropic", KEY);
    const input = { project_id: p.projectId, name: "From outside" };
    companies(() => claude([{ type: "tool_use", id: "call_1", name: "create_work_item", input }], "tool_use"));
    const history = historyOf(await ask(p.outsider, { model: "claude-opus-5-6", message: "Add it" }));
    const sent = companies(() => claude([{ type: "text", text: "No." }], "end_turn"));
    const events = await ask(p.outsider, { model: "claude-opus-5-6", history, decisions: { call_1: true } });
    expect(sent[0]!.body.messages.at(-1).content[0].is_error).toBe(true);
    expect(events).toContainEqual({ type: "failed", name: "create_work_item", message: expect.any(String) });
    expect(await titles()).not.toContain("From outside");
  });

  it("makes no approved change after Stop", async () => {
    const user = { id: p.member.id } as Parameters<typeof runAgent>[0]["user"];
    const input = { project_id: "ALP", name: "After stop" };
    const request = {
      provider: "anthropic" as const,
      key: KEY,
      model: "claude-opus-5-6",
      effort: "medium" as const,
      slug: p.workspace.slug,
      history: [{ role: "assistant", content: [{ type: "tool_use", id: "c1", name: "create_work_item", input }] }],
      message: "",
      about: "",
      instructions: "",
      decisions: { c1: true },
    };
    await expect(runAgent({ env, user }, request, () => {}, AbortSignal.abort())).rejects.toThrow();
    expect(await titles()).not.toContain("After stop");
  });

  it("ends the company's work on an answer when the person stops, even before its first word", async () => {
    let asked: AbortSignal | null | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      asked = init?.signal;
      return new Promise(() => {});
    });
    const body = { model: "claude-opus-5-6", effort: "medium", history: [], message: "Hi" };
    const reader = (await call(path, { token: p.member.token, body })).body!.getReader();
    const next = async () => new TextDecoder().decode((await reader.read()).value);
    expect(await next()).toContain('"history"');
    // Something is written while the model is silent, or the server would not see that the person left.
    expect(await next()).toContain('"ping"');
    expect(asked!.aborted).toBe(false);
    await reader.cancel();
    await vi.waitFor(() => expect(asked!.aborted).toBe(true));
  });

  it("says why when an answer is refused, cut off or the key fails, and keeps none of it", async () => {
    const half = { type: "tool_use", id: "call_1", name: "create_work_item", input: { name: "Half" } };
    for (const [answer, code] of [
      [() => claude([half], "refusal"), "ai_refused"],
      [() => claude([half], "max_tokens"), "ai_cut"],
      [() => claude([], "end_turn"), "ai_empty"],
      [
        () => Response.json({ type: "error", error: { type: "authentication_error" } }, { status: 401 }),
        "ai_key_refused",
      ],
    ] as const) {
      companies(answer);
      // oxlint-disable-next-line no-await-in-loop -- one fake company at a time
      const events = await ask(p.member, { model: "claude-haiku-5-5", message: "Hi" });
      expect(events.at(-1)).toMatchObject({ type: "error", code });
      expect(historyOf(events)).toHaveLength(1);
    }
  });

  it("works the same with OpenAI", async () => {
    const reasoning = { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "sealed" };
    const sent = companies(
      () => openai([reasoning, { type: "function_call", call_id: "c1", name: "list_projects", arguments: "{}" }]),
      () => openai([{ type: "message", role: "assistant", content: [{ type: "output_text", text: "One project." }] }])
    );
    const events = await ask(p.member, { model: "gpt-6.2-sol", message: "How many?" });
    expect(sent[0]!.url).toBe("https://api.openai.com/v1/responses");
    expect(sent[0]!.body).toMatchObject({ store: false, reasoning: { effort: "medium" } });
    expect(sent[1]!.body.input).toContainEqual(reasoning);
    expect(sent[1]!.body.input.at(-1)).toMatchObject({ type: "function_call_output", call_id: "c1" });
    expect(events).toContainEqual({ type: "text", text: "One project." });
    expect(events.at(-1)).toEqual({ type: "done" });
  });

  it("works the same with Google, sending back the signature on its tool calls", async () => {
    const asked = {
      role: "assistant",
      tool_calls: [
        {
          id: "c1",
          type: "function",
          function: { name: "list_projects", arguments: "{}" },
          extra_content: { google: { thought_signature: "signed" } },
        },
      ],
    };
    const sent = companies(
      () => google(asked, "tool_calls"),
      () => google({ role: "assistant", content: "One project." }, "stop")
    );
    const events = await ask(p.member, { model: "gemini-helium", message: "How many?" });
    expect(sent[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(sent[1]!.body.messages.at(-2)).toEqual(asked);
    expect(sent[1]!.body.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "c1" });
    expect(events.at(-1)).toEqual({ type: "done" });
  });

  it("drops what a stopped model was still doing when another took over", () => {
    const blocks = ["thinking", "text", "tool_use", "fallback", "thinking", "tool_use"].map((type) => ({ type }));
    expect(afterFallback(blocks).map(({ type }) => type)).toEqual(["text", "fallback", "thinking", "tool_use"]);
    expect(afterFallback(blocks.slice(4))).toHaveLength(2);
    expect(findModel("claude-opus-5-6")?.provider).toBe("anthropic");
  });
});
