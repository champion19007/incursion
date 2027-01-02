// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The AI agent at work on a work item: one saved chat for each person on each item. It runs here, in
// the workspace's own object, so it goes on when the person closes the page. Everyone who sees the item
// sees who has the agent on it and how that stands. Only the person who started a chat can read it: the
// agent looks things up as them, and may quote what the others are not allowed to see.

import type { TCall, TEffort, TProviderId } from "../agent/providers";
import type { TUser } from "../auth/auth-do";
import type { Env } from "../env";
import { fail, ok, type TResult } from "../sql";
import { readGuide } from "./agent-guide";

/** Runs at the same time in one workspace. They share the object's memory with everything else in it. */
export const MAX_RUNS = 8;
/** A chat that reached this length is not continued: each run holds all of it in memory. */
const MAX_HISTORY_CHARS = 2_000_000;
/** Whoever reads the chat this soon after a run ends has seen it, and needs no notification. An open page asks every 2 s. */
const LOOKING_MS = 6000;

export type TAgentStatus = "working" | "waiting" | "failed" | "done";

/** What a chat is made of, in order. */
type TSavedEvent =
  | { type: "you"; text: string }
  | { type: "decided"; decisions: Record<string, boolean> }
  | { type: "answer"; html: string }
  | { type: "tool"; name: string }
  | { type: "failed"; name: string; message: string }
  | { type: "approval"; calls: TCall[] }
  | { type: "error"; code: string; message: string };

export type TAgentPrompt = {
  user: TUser;
  slug: string;
  provider: TProviderId;
  /** The person's own key. It is never stored here. */
  key: string;
  model: string;
  effort: TEffort;
  message: string;
  decisions: Record<string, boolean>;
};

type TSession = {
  id: string;
  work_item_id: string;
  user_id: string;
  status: TAgentStatus;
  company: string;
  /** What the person said last (TSaid as JSON), until it is in the history. Trying again repeats it. */
  unsent: string | null;
  updated_at: number;
};
type TSaid = Pick<TAgentPrompt, "message" | "decisions">;

const nowSeconds = () => Math.floor(Date.now() / 1000);

export class AgentSessions {
  private readonly running = new Map<string, AbortController>();
  /** The chats that were read since their last run ended. */
  private readonly seen = new Set<string>();

  constructor(
    private readonly sql: SqlStorage,
    private readonly env: Env,
    /** Tells a person how their run ended. */
    private readonly notify: (userId: string, itemId: string, status: TAgentStatus) => void
  ) {
    // An object that has just started runs nothing, so these stopped when the last one ended.
    const cut = sql
      .exec<TSession>("UPDATE agent_sessions SET status = 'failed' WHERE status = 'working' RETURNING *")
      .toArray();
    for (const { id, user_id, work_item_id } of cut) {
      this.save(id, {
        type: "error",
        code: "interrupted",
        message:
          "The agent was interrupted. If you had approved a change, check whether it was made before you try again.",
      });
      // Not now: the workspace is still starting, and must start even if this fails.
      queueMicrotask(() => notify(user_id, work_item_id, "failed"));
    }
  }

  private session(itemId: string, userId: string) {
    return this.sql
      .exec<TSession>("SELECT * FROM agent_sessions WHERE work_item_id = ? AND user_id = ?", itemId, userId)
      .toArray()[0];
  }

  /** Adds a row to a chat. False when the chat is gone: removed, or with its work item or its person. */
  private insert(table: "agent_events" | "agent_messages", id: string, value: unknown) {
    return (
      this.sql.exec(
        `INSERT INTO ${table} (session_id, body) SELECT id, ? FROM agent_sessions WHERE id = ?`,
        JSON.stringify(value),
        id
      ).rowsWritten > 0
    );
  }

  private save(id: string, event: TSavedEvent) {
    return this.insert("agent_events", id, event);
  }

  /** Who has the agent on this work item, and this person's own chat as JSON texts. */
  list(itemId: string, userId: string) {
    const sessions = this.sql
      .exec<TSession>("SELECT * FROM agent_sessions WHERE work_item_id = ? ORDER BY updated_at DESC", itemId)
      .toArray();
    const mine = sessions.find((session) => session.user_id === userId);
    if (mine) this.seen.add(mine.id);
    return {
      sessions: sessions.map(({ user_id, status, company, updated_at }) => ({ user_id, status, company, updated_at })),
      events: mine
        ? this.sql
            .exec<{ body: string }>("SELECT body FROM agent_events WHERE session_id = ? ORDER BY id", mine.id)
            .toArray()
            .map(({ body }) => body)
        : [],
    };
  }

  /**
   * Starts a person's chat on a work item, or goes on with it. Without a message or decisions it tries a
   * failed run again. The promise is the run itself.
   */
  begin(itemId: string, prompt: TAgentPrompt): TResult<Promise<void>> {
    const old = this.session(itemId, prompt.user.id);
    const decided = Object.keys(prompt.decisions).length > 0;
    const isRetry = !prompt.message && !decided;
    if (isRetry && old?.status !== "failed") return fail(400, "message_required");
    if (decided && old?.status !== "waiting") return fail(409, "nothing_to_approve");
    if (old?.status === "working") return fail(409, "agent_working");
    if (old && old.company !== prompt.provider) return fail(409, "other_company");
    if (this.running.size >= MAX_RUNS) return fail(429, "agent_busy");
    const id = old?.id ?? crypto.randomUUID();
    const history = this.sql
      .exec<{ body: string }>("SELECT body FROM agent_messages WHERE session_id = ? ORDER BY id", id)
      .toArray()
      .map(({ body }) => body);
    if (history.reduce((total, body) => total + body.length, 0) > MAX_HISTORY_CHARS) return fail(413, "chat_too_long");

    const said: TSaid = isRetry
      ? (JSON.parse(old?.unsent ?? '{"message":"","decisions":{}}') as TSaid)
      : { message: prompt.message, decisions: prompt.decisions };
    this.sql.exec(
      `INSERT INTO agent_sessions (id, work_item_id, user_id, status, company, unsent, updated_at)
       VALUES (?, ?, ?, 'working', ?, ?, ?)
       ON CONFLICT (work_item_id, user_id)
       DO UPDATE SET status = 'working', unsent = excluded.unsent, updated_at = excluded.updated_at`,
      id,
      itemId,
      prompt.user.id,
      prompt.provider,
      JSON.stringify(said),
      nowSeconds()
    );
    if (decided) this.save(id, { type: "decided", decisions: prompt.decisions });
    if (prompt.message) this.save(id, { type: "you", text: prompt.message });
    const stopper = new AbortController();
    this.running.set(id, stopper);
    return ok(
      this.run(
        id,
        itemId,
        { ...prompt, ...said },
        history.map((body) => JSON.parse(body) as unknown),
        stopper
      )
    );
  }

  private async run(id: string, itemId: string, prompt: TAgentPrompt, history: unknown[], stopper: AbortController) {
    let status: TAgentStatus = "failed";
    /** Whether the history already holds the results of what was approved. */
    let settled = !Object.values(prompt.decisions).includes(true);
    try {
      // Loaded when used: the AI companies' libraries are large, and every other request would wait for them.
      const [{ PROVIDERS, providerError }, { runAgent }] = await Promise.all([
        import("../agent/providers"),
        import("../agent/run"),
      ]);
      const key = this.sql
        .exec<{ key: string }>(
          "SELECT p.identifier || '-' || w.sequence_id AS key FROM work_items w JOIN projects p ON p.id = w.project_id WHERE w.id = ?",
          itemId
        )
        .toArray()[0]?.key;
      try {
        await runAgent(
          { env: this.env, user: prompt.user },
          {
            ...prompt,
            history,
            instructions: readGuide(this.sql).instructions,
            about: `This chat is on work item ${key}. Nobody else can read it: to tell the others something, propose a comment.`,
          },
          (event) => {
            let kept = true;
            if (event.type === "history") {
              settled = true;
              this.sql.exec("UPDATE agent_sessions SET unsent = NULL WHERE id = ?", id);
              for (const message of event.messages) kept = this.insert("agent_messages", id, message);
            } else if (event.type === "done") status = "done";
            else if (event.type !== "text" && event.type !== "ping") {
              if (event.type === "approval") status = "waiting";
              kept = this.save(id, event);
            }
            if (!kept) stopper.abort();
          },
          stopper.signal
        );
      } catch (error) {
        const known = providerError(error, PROVIDERS[prompt.provider].name);
        const stopped = stopper.signal.aborted;
        if (!known && !stopped) console.error(error);
        const check = settled ? "" : " The change you approved may already be made: check before you try again.";
        this.save(id, {
          type: "error",
          code: stopped ? "stopped" : (known?.code ?? "internal_error"),
          message: `${stopped ? "You stopped the agent." : (known?.message ?? "Something went wrong on our side.")}${check}`,
        });
      }
    } finally {
      this.running.delete(id);
      const { rowsWritten } = this.sql.exec(
        "UPDATE agent_sessions SET status = ?, updated_at = ? WHERE id = ?",
        status,
        nowSeconds(),
        id
      );
      if (rowsWritten > 0 && !stopper.signal.aborted) {
        this.seen.delete(id);
        await new Promise((resolve) => setTimeout(resolve, LOOKING_MS));
        // Since then they may have read it, answered it, or removed the chat.
        const isNews = !this.seen.has(id) && !this.running.has(id) && this.session(itemId, prompt.user.id)?.id === id;
        if (isNews) this.notify(prompt.user.id, itemId, status);
      }
    }
  }

  /** Stops a run. What it has done so far stays. */
  stop(itemId: string, userId: string) {
    const session = this.session(itemId, userId);
    if (session) this.running.get(session.id)?.abort();
  }

  /** Takes the agent off the work item, and the chat with it. */
  remove(itemId: string, userId: string) {
    this.stop(itemId, userId);
    this.sql.exec("DELETE FROM agent_sessions WHERE work_item_id = ? AND user_id = ?", itemId, userId);
  }
}
