/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentChat, entriesOf } from "./agent-chat";

const options = { model: "m", effort: "medium" as const, project: "" };

/** A streamed answer, cut into pieces of 7 bytes: events and characters are split anywhere. */
const stream = (events: object[]) => {
  const bytes = new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""));
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let at = 0; at < bytes.length; at += 7) controller.enqueue(bytes.slice(at, at + 7));
        controller.close();
      },
    })
  );
};

const serve = (...answers: Response[]) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => answers.shift()!);
  vi.stubGlobal("fetch", fetch);
  return (call: number) => JSON.parse(String(fetch.mock.calls[call]![1].body));
};

const settled = (chat: AgentChat) => vi.waitFor(() => expect(chat.running).toBe(false));

afterEach(() => vi.unstubAllGlobals());

describe("AgentChat", () => {
  it("shows the answer, waits for approval, and sends the history back with the decision", async () => {
    const calls = [
      { id: "a", name: "create_work_item", input: {} },
      { id: "b", name: "create_work_item", input: {} },
    ];
    const sent = serve(
      stream([
        { type: "history", messages: ["said"] },
        { type: "tool", name: "list_projects" },
        { type: "text", text: "Zwölf " },
        { type: "text", text: "→ 12" },
        { type: "answer", html: "<p>Zwölf → 12</p>" },
        { type: "history", messages: ["asked"] },
        { type: "approval", calls },
      ]),
      stream([{ type: "done" }])
    );
    const chat = new AgentChat("demo");
    chat.send("Hi", options);
    await settled(chat);
    expect(chat.entries.map((entry) => entry.kind)).toEqual(["you", "looked", "agent", "approval"]);
    expect(chat.entries[2]).toMatchObject({ text: "Zwölf → 12", html: "<p>Zwölf → 12</p>" });

    const approval = chat.entries[3]!;
    if (approval.kind !== "approval") throw new Error("no approval");
    chat.decide(approval, { a: true }, options);
    expect(chat.running).toBe(false);
    chat.decide(approval, { b: false }, options);
    expect(chat.running).toBe(true);
    await settled(chat);
    expect(sent(1)).toMatchObject({ history: ["said", "asked"], decisions: { a: true, b: false } });
  });

  it("shows a failed change as failed, not among what was done", async () => {
    const failed = { type: "failed", name: "create_pull_request", message: "No" };
    serve(
      stream([
        { type: "tool", name: "create_work_item" },
        { type: "tool", name: "create_pull_request" },
        failed,
        { type: "tool", name: "create_pull_request" },
        failed,
        { type: "done" },
      ])
    );
    const chat = new AgentChat("demo");
    chat.send("Hi", options);
    await settled(chat);
    const shown = { kind: "failed", tool: "create_pull_request", message: "No" };
    expect(chat.entries.slice(1)).toEqual([{ kind: "looked", tools: ["create_work_item"] }, shown, shown]);
  });

  it("drops a half answer on an error, and tries again from the history", async () => {
    const sent = serve(
      stream([
        { type: "history", messages: ["said"] },
        { type: "text", text: "Half" },
        { type: "error", code: "ai_busy", message: "Busy" },
      ]),
      stream([{ type: "history", messages: ["x"] }])
    );
    const chat = new AgentChat("demo");
    chat.send("Hi", options);
    await settled(chat);
    expect(chat.entries.map((entry) => entry.kind)).toEqual(["you", "error"]);
    chat.retry(options);
    await settled(chat);
    expect(sent(1)).toEqual({ ...options, history: ["said"] });
    // The second stream stopped without an end.
    expect(chat.entries.at(-1)).toMatchObject({ kind: "error", code: "cut" });

    // A message that never arrived is sent again.
    const later = serve(Response.json({ error: "x", message: "No" }, { status: 503 }), stream([{ type: "done" }]));
    chat.send("Second", options);
    await settled(chat);
    chat.retry(options);
    await settled(chat);
    expect(later(1)).toMatchObject({ message: "Second", history: ["said", "x"] });
  });
});

describe("entriesOf", () => {
  it("shows a chat the server kept, with changes that got no answer as declined", () => {
    const calls = ["a", "b"].map((id) => ({ id, name: "create_comment", input: {} }));
    const entries = entriesOf([
      { type: "you", text: "Go" },
      { type: "tool", name: "get_work_item" },
      { type: "answer", html: "<p>Plan</p>" },
      { type: "approval", calls },
      { type: "decided", decisions: { a: true } },
      { type: "tool", name: "create_comment" },
      { type: "failed", name: "create_comment", message: "No" },
      { type: "approval", calls },
      { type: "you", text: "Stop" },
      { type: "error", code: "stopped", message: "You stopped the agent." },
    ]);
    expect(entries).toEqual([
      { kind: "you", text: "Go" },
      { kind: "looked", tools: ["get_work_item"] },
      { kind: "agent", text: "", html: "<p>Plan</p>" },
      { kind: "approval", calls, decisions: { a: true, b: false } },
      { kind: "failed", tool: "create_comment", message: "No" },
      { kind: "approval", calls, decisions: { a: false, b: false } },
      { kind: "you", text: "Stop" },
      { kind: "error", code: "stopped", message: "You stopped the agent." },
    ]);
  });
});
