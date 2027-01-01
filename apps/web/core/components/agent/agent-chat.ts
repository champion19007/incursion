/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { action, computed, makeObservable, observable, runInAction } from "mobx";

export type TEffort = "low" | "medium" | "high" | "xhigh" | "max";
export type TAiModel = { id: string; name: string; efforts: TEffort[] };
/** GET /api/users/me/ai-keys: every company, its models, and the end of this person's key or null. */
export type TAiProvider = { id: string; name: string; key_url: string; models: TAiModel[]; hint: string | null };

export type TCall = { id: string; name: string; input: unknown };
export type TEntry =
  | { kind: "you"; text: string }
  /** `html` replaces `text` once the answer is finished; the server makes it, with raw HTML escaped. */
  | { kind: "agent"; text: string; html?: string }
  | { kind: "looked"; tools: string[] }
  | { kind: "failed"; tool: string; message: string }
  | { kind: "approval"; calls: TCall[]; decisions: Record<string, boolean> }
  | { kind: "error"; code: string; message: string };

type TShownEvent =
  | { type: "text"; text: string }
  | { type: "answer"; html: string }
  | { type: "tool"; name: string }
  | { type: "failed"; name: string; message: string }
  | { type: "approval"; calls: TCall[] }
  | { type: "error"; code: string; message: string }
  | { type: "done" };
type TEvent = TShownEvent | { type: "history"; messages: unknown[] };
/** A chat on a work item, as the server keeps it (apps/edge/src/workspace/agent-sessions.ts). */
export type TSavedEvent =
  | TShownEvent
  | { type: "you"; text: string }
  | { type: "decided"; decisions: Record<string, boolean> };

type TOptions = { model: string; effort: TEffort; project: string };
type TSaid = { message?: string; decisions?: Record<string, boolean> };

/** The events in a server-sent stream, whatever way the network cut it into pieces. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<TEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- a stream is read in order
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const events = buffer.split("\n\n");
    buffer = events.pop()!;
    for (const event of events) yield JSON.parse(event.slice("data: ".length)) as TEvent;
    if (done) return;
  }
}

/** Adds what just happened to the entries on screen. */
const addEvent = (entries: TEntry[], event: TShownEvent) => {
  const last = entries.at(-1);
  const isOpen = last?.kind === "agent" && last.html === undefined;
  if (event.type === "text") {
    if (isOpen) last.text += event.text;
    else entries.push({ kind: "agent", text: event.text });
  } else if (event.type === "answer") {
    if (isOpen) last.html = event.html;
    else entries.push({ kind: "agent", text: "", html: event.html });
  } else if (event.type === "tool") {
    if (last?.kind === "looked") last.tools.push(event.name);
    else entries.push({ kind: "looked", tools: [event.name] });
  } else if (event.type === "failed") {
    // Its "tool" event came just before, and would read as done.
    if (last?.kind === "looked" && last.tools.length > 1) last.tools.pop();
    else entries.pop();
    entries.push({ kind: "failed", tool: event.name, message: event.message });
  } else if (event.type === "approval") entries.push({ kind: "approval", calls: event.calls, decisions: {} });
  else if (event.type === "error") {
    // A half-written answer is not in the history either.
    if (isOpen) entries.pop();
    entries.push({ kind: "error", code: event.code, message: event.message });
  }
};

/** The entries of a chat the server kept. */
export const entriesOf = (events: TSavedEvent[]) => {
  const entries: TEntry[] = [];
  for (const event of events) {
    if (event.type === "you" || event.type === "decided") {
      // A change without an answer by now was declined, which is what the server does too.
      const last = entries.at(-1);
      if (last?.kind === "approval")
        for (const { id } of last.calls)
          last.decisions[id] ??= event.type === "decided" && event.decisions[id] === true;
      if (event.type === "you") entries.push({ kind: "you", text: event.text });
    } else addEvent(entries, event);
  }
  return entries;
};

/** One conversation on the AI agent page. The server stores none of it: the history goes along with each message. */
export class AgentChat {
  entries: TEntry[] = [];
  running = false;
  /** In the format of the company whose model answers, so a chat stays with one company. */
  private history: unknown[] = [];
  /** What the person last said, until the server has it in the history. */
  private unsent: TSaid = {};
  private stopper: AbortController | null = null;

  constructor(
    private readonly workspaceSlug: string,
    readonly title = "",
    /** Whose model answers it. */
    readonly company = ""
  ) {
    makeObservable(this, {
      entries: observable,
      running: observable.ref,
      status: computed,
      send: action,
      decide: action,
      retry: action,
    });
  }

  get status(): "working" | "waiting" | "failed" | "done" {
    if (this.running) return "working";
    const last = this.entries.at(-1);
    if (last?.kind === "error") return "failed";
    const isWaiting = last?.kind === "approval" && last.calls.some(({ id }) => !(id in last.decisions));
    return isWaiting ? "waiting" : "done";
  }

  send(message: string, options: TOptions) {
    // Writing instead of answering a proposed change declines it, which is what the server does too.
    const last = this.entries.at(-1);
    let decisions: Record<string, boolean> | undefined;
    if (last?.kind === "approval") {
      for (const { id } of last.calls) last.decisions[id] ??= false;
      decisions = { ...last.decisions };
    }
    this.entries.push({ kind: "you", text: message });
    void this.run({ message, decisions, ...options });
  }

  /** Records an answer to one change; the agent goes on when all of them have one. */
  decide(entry: TEntry & { kind: "approval" }, answers: Record<string, boolean>, options: TOptions) {
    Object.assign(entry.decisions, answers);
    if (entry.calls.every((call) => call.id in entry.decisions)) {
      void this.run({ decisions: { ...entry.decisions }, ...options });
    }
  }

  /** After an error: says again what did not arrive, or carries on from what the agent already had. */
  retry(options: TOptions) {
    this.entries = this.entries.filter((entry) => entry.kind !== "error");
    void this.run({ ...this.unsent, ...options });
  }

  stop() {
    this.stopper?.abort();
  }

  private async run(body: TOptions & TSaid) {
    this.unsent = { message: body.message, decisions: body.decisions };
    const stopper = new AbortController();
    this.stopper = stopper;
    runInAction(() => (this.running = true));
    const fail = (code: string, message: string) =>
      runInAction(() => this.entries.push({ kind: "error", code, message }));
    // An approved change may have been made before the connection broke, and trying again repeats it.
    const check = () =>
      Object.values(this.unsent.decisions ?? {}).includes(true)
        ? " The change you approved may already be made: check before you try again."
        : "";
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(this.workspaceSlug)}/agent`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, history: this.history }),
        signal: stopper.signal,
      });
      if (!response.ok || !response.body) {
        const error = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
        fail(error.error ?? "failed", error.message ?? "The agent could not start. Try again.");
        return;
      }
      let ended = false;
      for await (const event of readEvents(response.body)) {
        if (stopper.signal.aborted) return;
        ended = event.type === "done" || event.type === "approval" || event.type === "error";
        this.apply(event);
      }
      if (!ended) fail("cut", `The connection was lost before the agent finished.${check()}`);
    } catch {
      if (!stopper.signal.aborted)
        fail("offline", `Could not reach the server.${check() || " Check your connection."}`);
    } finally {
      if (this.stopper === stopper) runInAction(() => (this.running = false));
    }
  }

  private apply(event: TEvent) {
    runInAction(() => {
      if (event.type === "history") {
        this.history.push(...event.messages);
        this.unsent = {};
      } else addEvent(this.entries, event);
    });
  }
}
