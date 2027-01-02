// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Reviewing on the Reviews page (src/agent/pull-request.ts), against a fake GitHub that keeps what it was sent.

import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { authStub, workspaceStub } from "../src/auth/stub";
import { callJson, call, type TTestUser } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

const COMMIT = "a".repeat(40);
const AT = "/repos/acme/shop/pulls/7";
const ANSWERS: Record<string, unknown> = {
  [`GET ${AT}`]: {
    state: "open",
    draft: false,
    changed_files: 2,
    mergeable_state: "clean",
    user: { login: "alice-dev" },
    head: { sha: COMMIT },
  },
  [`GET ${AT}/files`]: [
    { filename: "src/a.ts", status: "modified", additions: 1, deletions: 1, sha: "v1", patch: "@@ -1 +1 @@\n-a\n+b" },
    { filename: "logo.png", status: "added", additions: 0, deletions: 0, sha: "v2" },
  ],
  [`GET ${AT}/reviews`]: [
    { id: 1, user: { login: "bob-dev" }, state: "APPROVED", body: "", submitted_at: "2026-12-02T10:00:00Z" },
    { id: 2, user: { login: "bob-dev" }, state: "COMMENTED", body: "", submitted_at: "2026-12-02T11:00:00Z" },
  ],
  "GET /repos/acme/shop/issues/7/comments": [
    { id: 3, user: { login: "eve" }, body: "<script>alert(1)</script> **hi**", created_at: "2026-12-01T10:00:00Z" },
  ],
  "GET /repos/acme/shop": { permissions: { push: true }, allow_squash_merge: true, allow_merge_commit: false },
  "GET /user": { login: "alice-dev" },
  [`POST ${AT}/reviews`]: {},
  [`PUT ${AT}/merge`]: { merged: true },
};

const fakeGitHub = (answers: Record<string, unknown> = {}) => {
  const sent: { what: string; body: unknown; authorization: string | null }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init);
    const what = `${request.method} ${new URL(request.url).pathname}`;
    const text = await request.text();
    sent.push({ what, body: text ? JSON.parse(text) : null, authorization: request.headers.get("authorization") });
    const answer = { ...ANSWERS, ...answers }[what];
    if (typeof answer === "function") return answer() as Response;
    return answer === undefined ? Response.json({ message: "Not Found" }, { status: 404 }) : Response.json(answer);
  });
  return sent;
};
afterEach(() => vi.restoreAllMocks());

describe("reviewing on GitHub", () => {
  let p: Awaited<ReturnType<typeof setupProject>>;
  let base: string;
  beforeAll(async () => {
    p = await setupProject();
    const integrationId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("agile_integration", "create", integrationId, {
          project_id: p.projectId,
          provider: "github",
          repository: "acme/shop",
        })
      )
    );
    const id = uuid();
    await runInDurableObject(workspaceStub(env, p.workspace.id), (_, state) => {
      state.storage.sql.exec(
        `INSERT INTO pull_requests (id, project_id, integration_id, provider, repository, number, title, url, status,
           opened_at, changed_at) VALUES (?, ?, ?, 'github', 'acme/shop', '7', 'Fix', 'https://github.com/acme/shop/pull/7', 'open', 1, 1)`,
        id,
        p.projectId,
        integrationId
      );
    });
    base = `/api/workspaces/${p.workspace.slug}/pull-requests/${id}`;
    for (const person of [p.member, p.guest])
      // oxlint-disable-next-line no-await-in-loop -- two quick writes
      await authStub(env).setAiKey(person.id, "github", "test-github-token-4321");
  });
  const read = (actor: TTestUser) => callJson<Record<string, any>>(`${base}/github`, { token: actor.token });
  const post = (actor: TTestUser, action: string, body: object) =>
    call(`${base}/${action}`, { token: actor.token, body });

  it("reads the files, the conversation and how it can be merged", async () => {
    const sent = fakeGitHub();
    const { status, body } = await read(p.member);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      commit: COMMIT,
      is_mine: true,
      merge: { state: "clean", allowed: true, methods: ["squash", "rebase"] },
    });
    expect(body.files.map((file: { patch: unknown }) => file.patch)).toEqual(["@@ -1 +1 @@\n-a\n+b", null]);
    // In order of time, without the empty review that line comments leave behind.
    expect(body.activity.map((one: { by: string; state: string }) => [one.by, one.state])).toEqual([
      ["eve", "commented"],
      ["bob-dev", "approved"],
    ]);
    expect(body.activity[0].html).toContain("<strong>hi</strong>");
    expect(body.activity[0].html).not.toContain("<script");
    expect(new Set(sent.map(({ authorization }) => authorization))).toEqual(new Set(["Bearer test-github-token-4321"]));
  });

  it("reviews and merges the commit the reader saw", async () => {
    const sent = fakeGitHub();
    expect((await post(p.member, "review", { verdict: "approve", body: "", commit: COMMIT })).status).toBe(204);
    expect((await post(p.member, "merge", { method: "squash", commit: COMMIT })).status).toBe(204);
    expect(sent.map(({ what, body }) => [what, body])).toEqual([
      [`POST ${AT}/reviews`, { event: "APPROVE", body: "", commit_id: COMMIT }],
      [`PUT ${AT}/merge`, { merge_method: "squash", sha: COMMIT }],
    ]);
  });

  it("sends nothing for a request that makes no sense", async () => {
    const sent = fakeGitHub();
    const answers = await Promise.all([
      post(p.member, "review", { verdict: "changes", body: " ", commit: COMMIT }),
      post(p.member, "review", { verdict: "toString", body: "x", commit: COMMIT }),
      post(p.member, "review", { verdict: "approve", commit: "main" }),
      post(p.member, "merge", { method: "force", commit: COMMIT }),
      post(p.member, "merge", { method: "squash" }),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([400, 400, 400, 400, 400]);
    expect(sent).toEqual([]);
  });

  it("says why GitHub refused", async () => {
    fakeGitHub({ [`PUT ${AT}/merge`]: () => Response.json({ message: "Review required" }, { status: 405 }) });
    const answer = await post(p.member, "merge", { method: "squash", commit: COMMIT });
    expect(answer.status).toBe(422);
    expect(await answer.json()).toMatchObject({ message: expect.stringContaining("Review required") });
  });

  it("is only for project members with their own token, signed in", async () => {
    const sent = fakeGitHub();
    expect((await read(p.guest)).status).toBe(404);
    expect((await read(p.outsider)).status).toBeGreaterThanOrEqual(403);
    expect((await read(p.member2)).body.error).toBe("github_token_required");
    expect((await call(`${base}/github`)).status).toBe(401);
    expect(sent).toEqual([]);
  });
});
