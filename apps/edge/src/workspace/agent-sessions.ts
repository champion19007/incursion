// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The AI agent at work on a work item: one saved chat for each person on each item. It runs here, in
// the workspace's own object, so it goes on when the person closes the page. Everyone who sees the item
// sees who has the agent on it and how that stands. Only the person who started a chat can read it: the
// agent looks things up as them, and may quote what the others are not allowed to see.

import type { TCall, TEffort, TProviderId } from "../agent/providers";
import type { TUser } from "../auth/auth-do";
import { authStub } from "../auth/stub";
import type { Env } from "../env";
import { fail, ok, type TResult } from "../sql";
import { readGuide } from "./agent-guide";
import { failAgentRun } from "./sync/automation";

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

/** Work an automation handed to the agent (askAgent in sync/automation.ts). */
type TRequest = {
  id: number;
  rule_id: string;
  work_item_id: string;
  user_id: string;
  message: string;
  model: string;
  effort: string;
};

const nowSeconds = () => Math.floor(Date.now() / 1000);

export class AgentSessions {
  private readonly running = new Map<string, AbortController>();
  /** The chats that were read since their last run ended. */
  private readonly seen = new Set<string>();

  constructor(
    private readonly sql: SqlStorage,
    private readonly env: Env,
    /** Tells a person how their run ended. */
    private readonly notify: (userId: string, itemId: string, status: TAgentStatus) => void,
    private readonly canSee: (userId: string, itemId: string) => boolean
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
      const next = this.startRequests();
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
      await next;
    }
  }

  /** Starts what automations asked for, oldest first, while there is room. Ends when those runs have ended. */
  async startRequests(): Promise<void> {
    const runs: Promise<void>[] = [];
    while (this.running.size < MAX_RUNS) {
      const request = this.sql
        .exec<TRequest>(
          `UPDATE agent_requests SET started = 1
           WHERE id = (SELECT id FROM agent_requests WHERE started = 0 ORDER BY id LIMIT 1) RETURNING *`
        )
        .toArray()[0];
      if (!request) break;
      // oxlint-disable-next-line no-await-in-loop -- each one that starts takes up room
      const begun = await this.startRequest(request);
      if (begun.ok) runs.push(begun.value);
      else if (begun.code === "agent_busy") {
        this.sql.exec("UPDATE agent_requests SET started = 0 WHERE id = ?", request.id);
        break;
      } else failAgentRun(this.sql, request.rule_id, request.work_item_id, begun.code);
    }
    await Promise.all(runs);
  }

  private async startRequest(request: TRequest): Promise<TResult<Promise<void>>> {
    const { rule_id, work_item_id: itemId, user_id: userId, effort } = request;
    const { findModel } = await import("../agent/providers");
    const found = findModel(request.model);
    if (!found?.model.efforts.includes(effort as TEffort)) return fail(400, "unknown_model");
    const account = await authStub(this.env).agentAccount(userId, found.provider);
    if (!account?.key) return fail(409, "ai_key_missing");
    // Since the rule ran, it may have been switched off, or the person may have left.
    const rule = this.sql
      .exec<{ name: string; slug: string }>(
        "SELECT r.name, w.slug FROM automation_rules r, workspace w WHERE r.id = ? AND r.enabled = 1",
        rule_id
      )
      .toArray()[0];
    if (!rule) return fail(409, "rule_off");
    if (!this.canSee(userId, itemId)) return fail(404, "work_item_not_found");
    // A message would count as a no to the changes that wait for an answer.
    if (this.session(itemId, userId)?.status === "waiting") return fail(409, "agent_waiting");
    return this.begin(itemId, {
      user: account.user,
      slug: rule.slug,
      provider: found.provider,
      key: account.key,
      model: found.model.id,
      effort: effort as TEffort,
      message: `Automation “${rule.name}”: ${request.message}`,
      decisions: {},
    });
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
