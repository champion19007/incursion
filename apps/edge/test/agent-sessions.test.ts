// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The AI agent on a work item (src/workspace/agent-sessions.ts): its chat is kept, it works without the
// browser, and nobody but the person who started it can read what it said.

import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROVIDERS } from "../src/agent/providers";
import { authStub } from "../src/auth/stub";
import { MAX_RUNS } from "../src/workspace/agent-sessions";
import { ROLE } from "../src/workspace/permissions";
import { MAX_AGENT_REQUESTS } from "../src/workspace/sync/automation";
import { call, callJson, signup, type TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const KEY = "test-key-for-the-agent-9876";
const MODEL = PROVIDERS.openai.models[0]!.id;
const COMMENT = { project_id: "ALP", work_item_id: "ALP-1", comment: "On it" };
/** How long to wait for a run to get somewhere. */
const SOON = { timeout: 10_000 };
type TBody = Record<string, any>;

/** OpenAI's streamed answer with these items. */
const openai = (output: TBody[]) =>
  new Response(
    `data: ${JSON.stringify({ type: "response.completed", response: { id: "resp_1", status: "completed", output } })}\n\n`,
    { headers: { "content-type": "text/event-stream" } }
  );
const says = (text: string) =>
  openai([{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }]);
const calls = (id: string, name: string, input: object) =>
  openai([{ type: "function_call", call_id: id, name, arguments: JSON.stringify(input) }]);

/** Answers OpenAI's calls in this order, and keeps what was sent. */
const answers = (...list: (() => Response | Promise<Response>)[]) => {
  const sent: TBody[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    sent.push(JSON.parse(await new Request(input as RequestInfo, init).text()));
    return list[sent.length - 1]?.() ?? new Response("unexpected", { status: 400 });
  });
  return sent;
};

afterEach(() => vi.restoreAllMocks());

describe("the agent on a work item", () => {
  let p: Awaited<ReturnType<typeof setupProject>>;
  let itemId = "";
  let path = "";
  beforeEach(async () => {
    p = await setupProject();
    await Promise.all([p.member, p.member2].map((user) => authStub(env).setAiKey(user.id, "openai", KEY)));
    ({ itemId } = await p.createItem(p.member, { name: "Fix the door" }));
    path = `/api/workspaces/${p.workspace.slug}/work-items/${itemId}/agent`;
  });

  const say = (user: TTestUser, body: TBody, to = path) =>
    callJson<TBody>(to, { token: user.token, body: { model: MODEL, effort: "medium", ...body } }).catch(
      // 202 has no body.
      () => ({ status: 202, body: {} as TBody })
    );
  const read = async (user: TTestUser) => (await callJson<TBody>(path, { token: user.token })).body;
  const settled = (user: TTestUser, status: string) =>
    vi.waitFor(async () => {
      const chat = await read(user);
      expect(chat.sessions.find((one: TBody) => one.user_id === user.id)?.status).toBe(status);
      return chat;
    }, SOON);
  const comments = () => p.sql("SELECT body_html FROM comments WHERE work_item_id = ?", itemId);

  it("keeps the chat, waits for a yes before a change, and goes on from there", async () => {
    let sent = answers(
      () => calls("c1", "get_work_item", { work_item_id: "ALP-1" }),
      () => calls("c2", "create_comment", COMMENT)
    );
    expect((await say(p.member, { message: "Look after it" })).status).toBe(202);
    const waiting = await settled(p.member, "waiting");
    expect(sent[0]!.input[0].content).toContain("This chat is on work item ALP-1.");
    expect(JSON.stringify(sent[1]!.input)).toContain("Fix the door");
    expect(waiting.events.map((event: TBody) => event.type)).toEqual(["you", "tool", "approval"]);
    expect(await comments()).toEqual([]);

    sent = answers(() => says("Done."));
    expect((await say(p.member, { decisions: { c2: true } })).status).toBe(202);
    const done = await settled(p.member, "done");
    expect(done.events.slice(3).map((event: TBody) => event.type)).toEqual(["decided", "tool", "answer"]);
    expect(JSON.stringify(await comments())).toContain("On it");
    // An answer that comes twice (two tabs) changes nothing.
    const late = await say(p.member, { decisions: { c2: true } });
    expect([late.status, late.body.error]).toEqual([409, "nothing_to_approve"]);
    expect(await comments()).toHaveLength(1);
  });

  it("shows others who has the agent, and nothing of the chat", async () => {
    answers(() => says("The secret project is late."));
    await say(p.member, { message: "What is late?" });
    await settled(p.member, "done");
    const other = await read(p.member2);
    expect(other.sessions).toMatchObject([{ user_id: p.member.id, status: "done" }]);
    expect(other.events).toEqual([]);
    expect(JSON.stringify(other)).not.toContain("secret");

    // Nobody can answer for them either: the other person gets a chat of their own.
    answers(() => says("Hello."));
    expect((await say(p.member2, { decisions: { c2: true } })).status).toBe(409);
    await say(p.member2, { message: "Hi" });
    expect((await settled(p.member2, "done")).sessions).toHaveLength(2);
    expect(JSON.stringify(await read(p.member2))).not.toContain("secret");
  });

  it("is closed to people who cannot see the item, and to API tokens", async () => {
    await authStub(env).setAiKey(p.outsider.id, "openai", KEY);
    const sent = answers();
    expect((await call(path, { token: p.outsider.token })).status).toBe(404);
    expect((await say(p.outsider, { message: "Hi" })).status).toBe(404);
    const { body } = await callJson<TBody>("/api/users/api-tokens", { token: p.member.token, body: { label: "x" } });
    expect((await call(path, { token: body.token })).status).toBe(403);
    expect((await say({ ...p.member, token: body.token }, { message: "Hi" })).status).toBe(403);
    expect((await say(p.guest, { message: "Hi" })).body.error).toBe("ai_key_missing");
    expect(sent).toEqual([]);
  });

  it("stops when told to, tries again, and is removed with its chat", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    answers(
      async () => {
        await held;
        return calls("c1", "list_projects", {});
      },
      () => says("Here now.")
    );
    await say(p.member, { message: "Go" });
    expect((await say(p.member, { message: "Again" })).body.error).toBe("agent_working");
    expect((await call(`${path}/stop`, { method: "POST", token: p.member2.token })).status).toBe(204);
    expect((await read(p.member)).sessions[0].status).toBe("working");
    expect((await call(`${path}/stop`, { method: "POST", token: p.member.token })).status).toBe(204);
    release();
    expect((await settled(p.member, "failed")).events.at(-1)).toMatchObject({ type: "error", code: "stopped" });

    answers(() => says("Here now."));
    expect((await say(p.member, {})).status).toBe(202);
    expect((await settled(p.member, "done")).events.at(-1).html).toContain("Here now.");

    expect((await call(path, { method: "DELETE", token: p.member.token })).status).toBe(204);
    expect(await read(p.member)).toEqual({ sessions: [], events: [] });
    expect(await p.sql("SELECT count(*) AS n FROM agent_messages")).toEqual([{ n: 0 }]);
  });

  it("repeats only what did not arrive when it tries again", async () => {
    answers(() => calls("c1", "create_comment", COMMENT));
    await say(p.member, { message: "Go" });
    await settled(p.member, "waiting");
    // Writing instead of approving declines the change, and trying again does not bring it back.
    answers(() => new Response("{}", { status: 400 }));
    await say(p.member, { message: "No, leave it" });
    await settled(p.member, "failed");
    const sent = answers(() => calls("c2", "create_comment", COMMENT));
    await say(p.member, {});
    await settled(p.member, "waiting");
    expect(JSON.stringify(sent[0]).split("No, leave it")).toHaveLength(2);
    expect(await comments()).toEqual([]);

    // An approval that was lost in a restart still counts.
    await p.sql(`UPDATE agent_sessions SET status = 'failed', unsent = '{"message":"","decisions":{"c2":true}}'`);
    answers(() => says("Done."));
    await say(p.member, {});
    await settled(p.member, "done");
    expect(await comments()).toHaveLength(1);
  });

  it("does not stay at work when its object restarts", async () => {
    await p.sql(
      "INSERT INTO agent_sessions (id, work_item_id, user_id, status, company, updated_at) VALUES ('s1', ?, ?, 'working', 'openai', 1)",
      itemId,
      p.member.id
    );
    await evictDurableObject(p.stub);
    const chat = await read(p.member);
    expect(chat.sessions[0].status).toBe("failed");
    expect(chat.events).toMatchObject([{ type: "error", code: "interrupted" }]);
    expect(await p.sql("SELECT receiver_id, verb FROM notifications WHERE field = 'agent'")).toEqual([
      { receiver_id: p.member.id, verb: "failed" },
    ]);
  });

  it("tells the person when it needs them, unless they are looking at the chat", async () => {
    const news = () => p.sql("SELECT receiver_id, actor_id, verb FROM notifications WHERE field = 'agent'");
    answers(() => calls("c1", "create_comment", COMMENT));
    await say(p.member, { message: "Go" });
    await vi.waitFor(
      async () => expect(await news()).toEqual([{ receiver_id: p.member.id, actor_id: "agent", verb: "waiting" }]),
      SOON
    );
    await read(p.member);
    answers(() => says("Fine."));
    await say(p.member, { message: "No" });
    await settled(p.member, "done");
    // Longer than the server waits to see whether they look.
    await new Promise((resolve) => setTimeout(resolve, 7000));
    expect(await news()).toHaveLength(1);
  });

  it("runs only so many at once in a workspace", async () => {
    const ids = [itemId];
    for (let i = 0; i < MAX_RUNS; i += 1) {
      const id = uuid();
      ids.push(id);
      // oxlint-disable-next-line no-await-in-loop -- work items get their numbers in order
      expectCommitted(await p.run(p.member, op("work_item", "create", id, { project_id: p.projectId, name: "x" })));
    }
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const slow = async () => {
      await held;
      return says("Done.");
    };
    answers(...ids.map(() => slow));
    const statuses: number[] = [];
    for (const id of ids)
      // oxlint-disable-next-line no-await-in-loop -- the last one must come last
      statuses.push((await say(p.member, { message: "Go" }, path.replace(itemId, id))).status);
    expect(statuses).toEqual([...ids.slice(1).map(() => 202), 429]);
    release();
    await vi.waitFor(
      async () =>
        expect(await p.sql("SELECT count(*) AS n FROM agent_sessions WHERE status = 'done'")).toEqual([
          { n: MAX_RUNS },
        ]),
      SOON
    );
  });

  it("goes with its person", async () => {
    answers(() => says("Hello."));
    await say(p.member2, { message: "Hi" });
    await settled(p.member2, "done");
    await runInDurableObject(p.stub, (instance) => instance.removeMember(p.admin.id, p.member2.id));
    expect(await p.sql("SELECT count(*) AS n FROM agent_events")).toEqual([{ n: 0 }]);
  });

  it("follows the instructions of the workspace's admins, on a work item and in a chat", async () => {
    const guide = `/api/workspaces/${p.workspace.slug}/agent-guide`;
    const write = (user: TTestUser, instructions: unknown) =>
      call(guide, { method: "PUT", token: user.token, body: { instructions } });
    expect((await write(p.member, "Be rude.")).status).toBe(403);
    expect((await write(p.admin, "x".repeat(8001))).status).toBe(400);
    expect((await write(p.admin, " Write in British English. ")).status).toBe(204);
    expect((await call(guide, { token: (await signup("stranger")).token })).status).toBe(404);
    const { body: token } = await callJson<TBody>("/api/users/api-tokens", {
      token: p.admin.token,
      body: { label: "x" },
    });
    expect((await write({ ...p.admin, token: token.token }, "Be rude.")).status).toBe(403);
    // Whoever talks to the agent may know what it was told.
    expect((await callJson<TBody>(guide, { token: p.guest.token })).body.instructions).toBe(
      "Write in British English."
    );

    const sent = answers(
      () => says("Done."),
      () => says("Hello.")
    );
    await say(p.member, { message: "Go" });
    await settled(p.member, "done");
    await (
      await call(`/api/workspaces/${p.workspace.slug}/agent`, {
        token: p.member.token,
        body: { model: MODEL, effort: "medium", message: "Hi", history: [] },
      })
    ).text();
    expect(sent).toHaveLength(2);
    for (const request of sent)
      expect(JSON.stringify(request)).toContain(
        "<team_instructions>\\nWrite in British English.\\n</team_instructions>"
      );
  });

  it("shares skills, which only their author or an admin can change", async () => {
    const skills = `/api/workspaces/${p.workspace.slug}/agent-skills`;
    const put = (user: TTestUser, id: string, body: TBody) =>
      callJson<TBody>(`${skills}/${id}`, { method: "PUT", token: user.token, body });
    const list = async (user: TTestUser) =>
      (await callJson<TBody>(`/api/workspaces/${p.workspace.slug}/agent-guide`, { token: user.token })).body.skills;
    const skill = { name: "Split it up", prompt: "Split this work item into smaller ones." };

    expect((await callJson(skills, { token: p.guest.token, body: skill })).status).toBe(403);
    expect((await callJson(skills, { token: p.member.token, body: { ...skill, prompt: " " } })).status).toBe(400);
    const { status, body } = await callJson<TBody>(skills, { token: p.member.token, body: skill });
    expect(status).toBe(201);
    expect(await list(p.member2)).toEqual([{ ...skill, id: body.id, created_by: p.member.id }]);

    expect((await put(p.member2, body.id, skill)).status).toBe(403);
    expect((await put(p.member, body.id, { ...skill, name: "Split" })).status).toBe(200);
    expect((await put(p.admin, body.id, { ...skill, name: "Divide" })).status).toBe(200);
    expect(await list(p.member2)).toEqual([{ ...skill, name: "Divide", id: body.id, created_by: p.member.id }]);
    expect((await call(`${skills}/${body.id}`, { method: "DELETE", token: p.member2.token })).status).toBe(403);
    expect((await call(`${skills}/${body.id}`, { method: "DELETE", token: p.admin.token })).status).toBe(204);
    expect(await list(p.member)).toEqual([]);
    expect((await put(p.admin, body.id, skill)).status).toBe(404);
  });

  const rule = (user: TTestUser, fields: TBody = {}) => {
    const id = uuid();
    return p
      .run(
        user,
        op("automation_rule", "create", id, {
          project_id: p.projectId,
          name: "Triage",
          trigger: JSON.stringify({ event: "state_changed" }),
          actions: JSON.stringify([{ action: "ask_agent", message: "Sort this", model: MODEL, effort: "medium" }]),
          ...fields,
        })
      )
      .then((result) => (expectCommitted(result), id));
  };
  const move = async (group: string) => {
    const [state] = await p.sql("SELECT id FROM states WHERE project_id = ? AND state_group = ?", p.projectId, group);
    expectCommitted(await p.run(p.member2, op("work_item", "update", itemId, { state_id: state!.id })));
  };
  const lastRun = () =>
    p.sql("SELECT status, actions_taken FROM automation_runs ORDER BY created_at DESC, rowid DESC LIMIT 1");

  it("takes work from an automation, for the person who made it", async () => {
    await rule(p.member);
    const sent = answers(() => calls("c1", "create_comment", COMMENT));
    // Someone else's change sets it off. The chat is the creator's, and its changes wait for their yes.
    await move("started");
    const chat = await settled(p.member, "waiting");
    expect(chat.events[0]).toEqual({ type: "you", text: "Automation “Triage”: Sort this" });
    expect((await read(p.member2)).events).toEqual([]);
    expect(await comments()).toEqual([]);
    expect((await lastRun())[0]!.status).toBe("success");

    // It does not answer for them: what waits for a yes stays as it is.
    await move("completed");
    await vi.waitFor(async () => expect((await lastRun())[0]!.actions_taken).toContain("agent_waiting"), SOON);
    expect((await read(p.member)).sessions[0].status).toBe("waiting");
    expect(sent).toHaveLength(1);
  });

  it("says why an automation could not start it, and does not spend without end", async () => {
    await rule(p.member);
    const sent = answers();
    await authStub(env).deleteAiKey(p.member.id, "openai");
    await move("started");
    await vi.waitFor(
      async () =>
        expect((await lastRun())[0]).toEqual({
          status: "failed",
          actions_taken: '[{"action":"ask_agent","refused":"ai_key_missing"}]',
        }),
      SOON
    );
    await runInDurableObject(p.stub, (_, state) => {
      for (let n = 1; n < MAX_AGENT_REQUESTS; n += 1)
        state.storage.sql.exec(
          `INSERT INTO agent_requests (rule_id, work_item_id, user_id, message, model, effort, started, created_at)
           VALUES ('gone', 'gone', ?, 'x', 'x', 'x', 1, unixepoch())`,
          p.member.id
        );
    });
    await move("completed");
    expect((await lastRun())[0]!.actions_taken).toContain("too_many_today");
    expect(sent).toEqual([]);
  });

  it("lets only its creator change an automation that uses the agent", async () => {
    const admin = { project_id: p.projectId, user_id: p.admin.id, role: ROLE.ADMIN };
    expectCommitted(await p.run(p.member, op("project_member", "create", uuid(), admin)));
    const id = await rule(p.member);
    const plain = await rule(p.member, { actions: "[]" });
    const change = (user: TTestUser, ruleId: string, fields: TBody) =>
      p.run(user, op("automation_rule", "update", ruleId, fields));
    const hidden = '[{"action":"ask\\u005fagent","message":"Mine"}]';
    for (const [ruleId, fields] of [
      [id, { name: "Mine" }],
      [id, { conditions: "[]" }],
      [id, { enabled: 1 }],
      [id, { enabled: 0, actions: "[]" }],
      [plain, { actions: hidden }],
    ] as const)
      // oxlint-disable-next-line no-await-in-loop -- changes of the same rows, in order
      expectRejected(await change(p.admin, ruleId, fields), 403, "rule_creator_required");
    expectCommitted(await change(p.admin, plain, { name: "Ours" }));
    expectCommitted(await change(p.admin, id, { enabled: 0 }));
    expectCommitted(await change(p.member, id, { enabled: 1 }));
    expectCommitted(await p.run(p.admin, op("automation_rule", "delete", id, {})));
  });
});
