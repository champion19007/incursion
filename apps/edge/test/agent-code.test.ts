// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The AI agent's code tools (src/agent/code.ts), against a fake GitHub that keeps what it was sent.

import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { applyChanges, CODE_TOOLS } from "../src/agent/code";
import { authStub } from "../src/auth/stub";
import { callTool, isRead } from "../src/mcp/handler";
import { call, callJson, type TTestUser } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

const TOKEN = "test-github-token-4321";
type TBody = Record<string, any>;
type TSent = { method: string; path: string; body: TBody; authorization: string | null };

const PR = {
  number: 7,
  state: "open",
  draft: true,
  node_id: "PR_1",
  title: "ALP-1: Fix the total",
  html_url: "https://github.com/acme/shop/pull/7",
  head: { ref: "fix-total", sha: "abc", repo: { full_name: "acme/shop" } },
  base: { ref: "main", repo: { full_name: "acme/shop", default_branch: "main" } },
};

/** Answers by "METHOD /path", without the query. */
const fakeGitHub = (answers: Record<string, unknown> = {}) => {
  const sent: TSent[] = [];
  const known: Record<string, unknown> = {
    "GET /repos/acme/shop": { default_branch: "main" },
    "GET /repos/acme/shop/git/ref/heads/main": { object: { sha: "abc" } },
    "GET /repos/acme/shop/contents/src/total.ts": { type: "file", size: 9, content: btoa("a\nb\nc\n") },
    "POST /repos/acme/shop/git/refs": {},
    "POST /repos/acme/shop/pulls": { number: 8, html_url: "https://github.com/acme/shop/pull/8" },
    "GET /repos/acme/shop/pulls/7": PR,
    "POST /graphql": { data: { createCommitOnBranch: { commit: { oid: "def", url: "https://github.com/c/def" } } } },
    ...answers,
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init);
    const { pathname, host } = new URL(request.url);
    const text = await request.text();
    const path = host === "api.github.com" ? pathname : `${host}${pathname}`;
    sent.push({
      method: request.method,
      path,
      body: text ? JSON.parse(text) : {},
      authorization: request.headers.get("authorization"),
    });
    const answer = known[`${request.method} ${path}`];
    if (answer instanceof Response) return answer;
    return answer === undefined ? Response.json({ message: "Not Found" }, { status: 404 }) : Response.json(answer);
  });
  return sent;
};
const writes = (sent: TSent[]) => sent.filter(({ method }) => method !== "GET");

afterEach(() => vi.restoreAllMocks());

describe("AI agent: code", () => {
  let p: Awaited<ReturnType<typeof setupProject>>;
  beforeAll(async () => {
    p = await setupProject();
    expectCommitted(
      await p.run(
        p.member,
        op("agile_integration", "create", uuid(), {
          project_id: p.projectId,
          provider: "github",
          repository: "acme/shop",
        })
      )
    );
    for (const person of [p.member, p.guest, p.outsider])
      // oxlint-disable-next-line no-await-in-loop -- three quick writes
      await authStub(env).setAiKey(person.id, "github", TOKEN);
  });

  const use = async (user: TTestUser, name: string, input: TBody) => {
    const tool = CODE_TOOLS.find((one) => one.name === name)!;
    const context = { env, user: { id: user.id } } as unknown as Parameters<typeof callTool>[0];
    const { content, isError } = await callTool(context, tool, { workspace_slug: p.workspace.slug, ...input });
    return { text: content[0]!.text, isError };
  };
  const change = { path: "src/total.ts", old_text: "b", new_text: "B" };
  const proposal = { repository: "acme/shop", branch: "alp-1", title: "ALP-1: Fix", description: "Why" };

  it("asks before every tool that writes", () => {
    expect(CODE_TOOLS.filter((tool) => !isRead(tool)).map(({ name }) => name)).toEqual([
      "create_pull_request",
      "update_pull_request_code",
      "update_pull_request",
      "create_pull_request_review",
      "create_coding_task",
    ]);
  });

  it("opens a pull request from a new branch, never committing to the default one", async () => {
    const sent = fakeGitHub();
    const { text, isError } = await use(p.member, "create_pull_request", {
      ...proposal,
      changes: [change, { path: "src/new.ts", content: "é" }, { path: "src/old.ts", delete: true }],
    });
    expect(isError, text).toBe(false);
    expect(JSON.parse(text)).toMatchObject({ number: 8, branch: "incursion/alp-1" });
    const [ref, commit, pr] = writes(sent);
    expect(ref!.body).toEqual({ ref: "refs/heads/incursion/alp-1", sha: "abc" });
    expect(commit!.body.variables.input).toMatchObject({
      branch: { repositoryNameWithOwner: "acme/shop", branchName: "incursion/alp-1" },
      expectedHeadOid: "abc",
      fileChanges: {
        additions: [
          { path: "src/total.ts", contents: btoa("a\nB\nc\n") },
          { path: "src/new.ts", contents: "w6k=" },
        ],
        deletions: [{ path: "src/old.ts" }],
      },
    });
    expect(pr!.body).toMatchObject({ head: "incursion/alp-1", base: "main" });
    expect(sent.every(({ authorization }) => authorization === `Bearer ${TOKEN}`)).toBe(true);
  });

  it("reaches only repositories connected to the person's own projects, whatever their token opens", async () => {
    const sent = fakeGitHub();
    for (const [user, repository] of [
      [p.member, "acme/secret"],
      [p.member, "acme/shop/../secret"],
      [p.guest, "acme/shop"],
      [p.outsider, "acme/shop"],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop -- one fake GitHub
      const { text, isError } = await use(user, "get_code_file", { repository, path: "src/total.ts" });
      expect(isError).toBe(true);
      expect(text).toContain("not connected");
    }
    expect(sent).toEqual([]);
  });

  it("refuses paths and branches that lead elsewhere, and changes to workflows, before writing anything", async () => {
    const sent = fakeGitHub();
    const refused = [
      ["get_code_file", { path: "../../secret/contents/key" }],
      ["list_code_files", { ref: ".." }],
      ["create_pull_request", { ...proposal, base: "../../../secret", changes: [change] }],
      ["create_pull_request", { ...proposal, changes: [{ path: ".github/workflows/ci.yml", content: "x" }] }],
      ["create_pull_request", { ...proposal, changes: [{ path: ".GitHub/x", delete: true }] }],
      ["create_pull_request", { ...proposal, changes: [{ ...change, old_text: "missing" }] }],
      ["create_pull_request", { ...proposal, changes: ["src/total.ts"] }],
      ["create_pull_request", { ...proposal, changes: [] }],
    ] as const;
    for (const [name, input] of refused) {
      // oxlint-disable-next-line no-await-in-loop -- one fake GitHub
      const { isError, text } = await use(p.member, name, { repository: "acme/shop", ...input });
      expect(isError, `${name}: ${text}`).toBe(true);
    }
    expect(writes(sent)).toEqual([]);
    expect(sent.every(({ path }) => path.startsWith("/repos/acme/shop"))).toBe(true);
  });

  it("commits to an open pull request's own branch, but not to a fork's, a closed one's or the default", async () => {
    const input = { repository: "acme/shop", number: 7, message: "Fix it", changes: [change] };
    let sent = fakeGitHub();
    expect((await use(p.member, "update_pull_request_code", input)).isError).toBe(false);
    expect(writes(sent)[0]!.body.variables.input.branch.branchName).toBe("fix-total");
    for (const other of [
      { ...PR, state: "closed" },
      { ...PR, head: { ...PR.head, repo: { full_name: "someone/shop" } } },
      { ...PR, head: { ...PR.head, repo: null } },
      { ...PR, head: { ...PR.head, ref: "main" } },
    ]) {
      vi.restoreAllMocks();
      sent = fakeGitHub({ "GET /repos/acme/shop/pulls/7": other });
      // oxlint-disable-next-line no-await-in-loop -- one fake GitHub
      expect((await use(p.member, "update_pull_request_code", input)).isError).toBe(true);
      expect(writes(sent)).toEqual([]);
    }
  });

  it("moves a pull request along and reviews it without approving it", async () => {
    const sent = fakeGitHub({
      "PUT /repos/acme/shop/pulls/7/update-branch": {},
      "POST /repos/acme/shop/pulls/7/requested_reviewers": {},
      "POST /repos/acme/shop/pulls/7/reviews": { html_url: "https://github.com/r" },
    });
    const at = { repository: "acme/shop", number: 7 };
    const moved = await use(p.member, "update_pull_request", {
      ...at,
      ready: true,
      reviewers: ["octo"],
      update_branch: true,
    });
    expect(JSON.parse(moved.text).done).toHaveLength(3);
    expect((await use(p.member, "create_pull_request_review", { ...at, body: "Looks right" })).isError).toBe(false);
    expect(writes(sent).at(-1)!.body).toEqual({ event: "COMMENT", body: "Looks right" });
  });

  const task = { repository: "acme/shop", title: "ALP-1: Fix the total", instructions: "Round it." };
  const copilotIs = (...logins: string[]) => ({
    "POST /graphql": {
      data: { repository: { suggestedActors: { nodes: logins.map((login) => ({ login })) } } },
    },
    "POST /repos/acme/shop/issues": { number: 9, html_url: "https://github.com/acme/shop/issues/9" },
  });

  it("hands code to another agent through an issue, in the way that agent listens for", async () => {
    const sent = fakeGitHub(copilotIs("copilot-swe-agent", "octo"));
    const claude = await use(p.member, "create_coding_task", { ...task, agent: "Claude Code" });
    expect(JSON.parse(claude.text)).toMatchObject({ number: 9, url: "https://github.com/acme/shop/issues/9" });
    expect(writes(sent).map(({ body }) => body)).toEqual([{ title: task.title, body: "@claude Round it." }]);

    expect((await use(p.member, "create_coding_task", { ...task, agent: "GitHub Copilot" })).isError).toBe(false);
    expect(writes(sent).at(-1)!.body).toEqual({
      title: task.title,
      body: "Round it.",
      assignees: ["copilot-swe-agent[bot]"],
    });
  });

  it("opens no issue that nobody would pick up, and none in a repository that is not connected", async () => {
    const sent = fakeGitHub(copilotIs("octo"));
    const refused = [
      [p.member, { ...task, agent: "GitHub Copilot" }, "does not offer Copilot"],
      [p.member, { ...task, agent: "toString" }, "agent"],
      [p.member, { ...task, agent: "Claude Code", repository: "acme/secret" }, "not connected"],
      [p.outsider, { ...task, agent: "Claude Code" }, "not connected"],
    ] as const;
    for (const [user, input, why] of refused) {
      // oxlint-disable-next-line no-await-in-loop -- one fake GitHub
      const { isError, text } = await use(user, "create_coding_task", input);
      expect(isError).toBe(true);
      expect(text).toContain(why);
    }
    expect(sent.filter(({ path }) => path.endsWith("/issues"))).toEqual([]);
  });

  it("shows how far the other agent is, with its pull requests but not other issues", async () => {
    const mention = (issue: TBody) => ({ event: "cross-referenced", source: { issue } });
    fakeGitHub({
      "GET /repos/acme/shop/issues/9": { title: task.title, state: "open", assignees: [{ login: "Copilot" }] },
      "GET /repos/acme/shop/issues/9/comments": [{ user: { login: "claude[bot]" }, body: "Working on it" }],
      "GET /repos/acme/shop/issues/9/timeline": [
        { event: "assigned" },
        mention({ number: 10, title: "Same bug", state: "open" }),
        mention({ number: 11, title: "Fix", state: "open", html_url: "https://github.com/p/11", pull_request: {} }),
      ],
    });
    const { text } = await use(p.member, "get_coding_task", { repository: "acme/shop", number: 9 });
    expect(JSON.parse(text)).toEqual({
      title: task.title,
      state: "open",
      assignees: ["Copilot"],
      comments: [{ by: "claude[bot]", text: "Working on it" }],
      pull_requests: [{ number: 11, title: "Fix", state: "open", url: "https://github.com/p/11" }],
    });
  });

  it("reads a pull request, and a failed check's log without sending the token to the log's host", async () => {
    const sent = fakeGitHub({
      "GET /repos/acme/shop/pulls/7/files": [{ filename: "src/total.ts", status: "modified", patch: "+B" }],
      "GET /repos/acme/shop/pulls/7/reviews": [],
      "GET /repos/acme/shop/pulls/7/comments": [],
      "GET /repos/acme/shop/actions/runs": { workflow_runs: [{ id: 3 }] },
      "GET /repos/acme/shop/actions/runs/3/jobs": {
        jobs: [
          { id: 4, name: "lint", conclusion: "success" },
          { id: 5, name: "test", conclusion: "failure" },
        ],
      },
      "GET /repos/acme/shop/actions/jobs/5/logs": new Response(null, {
        status: 302,
        headers: { location: "https://logs.example/5" },
      }),
      "GET logs.example/5": new Response("expected 2, got 3"),
    });
    const { text } = await use(p.member, "get_pull_request", { repository: "acme/shop", number: 7 });
    expect(JSON.parse(text)).toMatchObject({
      failed_checks: [{ check_id: 5, name: "test" }],
      files: [{ path: "src/total.ts", patch: "+B" }],
    });
    const log = await use(p.member, "get_check_log", { repository: "acme/shop", check_id: 5 });
    expect(log.text).toContain("expected 2, got 3");
    expect(sent.at(-1)).toMatchObject({ path: "logs.example/5", authorization: null });
  });

  it("keeps the GitHub token like the AI keys: checked, sealed and never shown", async () => {
    const sent = fakeGitHub({ "GET /user": { login: "octo" } });
    const path = "/api/users/me/ai-keys";
    const saved = await call(`${path}/github`, { method: "PUT", token: p.member2.token, body: { key: TOKEN } });
    expect(saved.status).toBe(204);
    expect(sent[0]!.path).toBe("/user");
    const { body } = await callJson<TBody[]>(path, { token: p.member2.token });
    expect(body.find(({ id }) => id === "github")).toMatchObject({ hint: "4321", models: [] });
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("builds edits to one file on each other, and takes replacement text literally", async () => {
    const files = await applyChanges(
      [
        { path: "a", old_text: "one", new_text: "$& two" },
        { path: "a", old_text: "two", new_text: "three" },
      ],
      async () => "one"
    );
    expect(files.get("a")).toBe("$& three");
  });
});
