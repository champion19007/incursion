// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- deliveries must arrive in order */

// Provider connections (Phase 4l): Django's rules from app/views/agile_integrations.py, plus the
// edge-only ones: the signing secret is derived, and a forged request never reaches the workspace.

import { describe, expect, it } from "vitest";
import { ROLE } from "../src/workspace/permissions";
import { call, callJson, type TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const encoder = new TextEncoder();
const sign = async (secret: string, body: string) => {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return `sha256=${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
};

/** setupProject's Alpha with a connection made by its admin, and helpers to send it webhooks. */
const setup = async (provider = "github", repository = "acme/shop") => {
  const p = await setupProject();
  const integrationId = uuid();
  expectCommitted(
    await p.run(
      p.member,
      op("agile_integration", "create", integrationId, { project_id: p.projectId, provider, repository })
    )
  );
  const secretOf = (actor: TTestUser | undefined, id = integrationId) =>
    callJson<{ secret?: string; error?: string }>(
      `/api/workspaces/${p.workspace.slug}/agile-hooks/${id}/secret`,
      actor ? { token: actor.token } : {}
    );
  const secret = (await secretOf(p.member)).body.secret!;
  const path = `/api/agile-hooks/${p.workspace.id}/${integrationId}`;
  /** A webhook as the provider sends it: no session, no Origin, signed over the exact body. */
  const deliver = async (event: string, payload: unknown, headers?: Record<string, string>) =>
    callJson<Record<string, unknown>>(path, {
      body: payload,
      origin: null,
      headers: headers ?? {
        "x-github-event": event,
        "x-hub-signature-256": await sign(secret, JSON.stringify(payload)),
      },
    });
  return { ...p, integrationId, secret, secretOf, path, deliver, repository };
};

const issueEvent = (state = "open", title = "Checkout fails", repository = "acme/shop") => ({
  action: "opened",
  repository: { full_name: repository },
  issue: { id: 9001, title, body: "Steps:\n<b>1</b> pay", state, html_url: "https://example.com/acme/shop/issues/1" },
});

/** A state's name as a commit message names it. */
const slug = (name: unknown) => String(name).toLowerCase().replaceAll(" ", "-");
const push = (messages: string[]) => ({
  object_kind: "push",
  project: { path_with_namespace: "acme/api" },
  commits: messages.map((message, index) => ({ id: `abc${index}def0123456789`, message })),
});

/** A GitHub pull_request delivery naming ALP-1 in its title and ALP-2 in its branch. */
const pr = (action: string, merged: boolean, state = "open") => ({
  action,
  repository: { full_name: "acme/shop" },
  pull_request: {
    number: 7,
    title: "Fix ALP-1 and more",
    body: "Also mentions ALP-99, which does not exist.",
    html_url: "https://github.com/acme/shop/pull/7",
    state,
    merged,
    head: { ref: "alp-2-signup" },
  },
});

describe("provider connections", () => {
  it("project admins add and remove connections; nobody edits one or adds an unknown provider", async () => {
    const p = await setup();
    const create = (actor: TTestUser, fields: Record<string, unknown>) =>
      p.run(actor, op("agile_integration", "create", uuid(), { project_id: p.projectId, ...fields }));
    expectRejected(
      await create(p.member2, { provider: "gitlab", repository: "acme/api" }),
      403,
      "project_admin_required"
    );
    expectRejected(await create(p.member, { provider: "gitea", repository: "acme/api" }), 400, "invalid_field");
    expectRejected(await create(p.member, { provider: "github", repository: "not a path!" }), 400, "invalid_field");
    expectRejected(
      await p.run(p.member, op("agile_integration", "update", p.integrationId, { repository: "acme/other" })),
      400,
      "invalid_field"
    );
    // Every field is fixed at creation, so the field rules refuse any update before the
    // connection's own "not editable" rule is reached.
    expectRejected(await p.run(p.member, op("agile_integration", "update", p.integrationId, {})), 400, "invalid_field");
    expectRejected(await p.run(p.member, op("agile_delivery", "create", uuid(), {})), 403, "server_only");
    // Only project admins see connections.
    const seen = async (actor: TTestUser) => {
      const snapshot = await p.snapshot(actor);
      return snapshot.ok ? (snapshot.value.entities.agile_integration ?? []).length : -1;
    };
    expect([await seen(p.member), await seen(p.member2), await seen(p.guest)]).toEqual([1, 0, 0]);
    expectCommitted(await p.run(p.member, op("agile_integration", "delete", p.integrationId)));
    expect((await p.deliver("issues", issueEvent())).status).toBe(404);
  });

  it("the signing secret goes to the person who made the connection, and to no one else", async () => {
    const p = await setup();
    expect(p.secret).toMatch(/^[0-9a-f]{64}$/);
    expect((await p.secretOf(p.member)).body.secret).toBe(p.secret);
    for (const actor of [p.member2, p.guest, p.outsider, p.admin]) {
      expect((await p.secretOf(actor)).status).toBe(404);
    }
    expect((await p.secretOf(undefined)).status).toBe(401);
    expect((await p.secretOf(p.member, uuid())).status).toBe(404);
    // It is not stored: no column holds it.
    const columns = await p.sql("SELECT name FROM pragma_table_info('agile_integrations')");
    expect(columns.map((column) => column.name)).not.toContain("secret");
    // Another connection has another secret.
    const other = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("agile_integration", "create", other, { project_id: p.projectId, provider: "gitlab", repository: "a/b" })
      )
    );
    expect((await p.secretOf(p.member, other)).body.secret).not.toBe(p.secret);
  });

  it("a signed issue event makes a work item, a later one updates it, and a replay changes nothing", async () => {
    const p = await setup();
    const opened = await p.deliver("issues", issueEvent());
    expect(opened).toMatchObject({ status: 200, body: { processed: true, changed: 1 } });
    const [item] = await p.sql(
      `SELECT w.id, w.name, w.description_html, w.created_by, s.state_group, a.kind FROM work_items w
       JOIN states s ON s.id = w.state_id LEFT JOIN agile_items a ON a.id = w.id WHERE w.project_id = ?`,
      p.projectId
    );
    expect(item).toMatchObject({
      name: "Checkout fails",
      state_group: "unstarted",
      kind: "issue",
      created_by: p.member.id,
      // The provider's text is escaped, never trusted as HTML.
      description_html: "<p>Steps:<br>&lt;b&gt;1&lt;/b&gt; pay</p>",
    });

    // The address works with a trailing slash too.
    const slashed = await callJson<Record<string, unknown>>(`${p.path}/`, {
      body: issueEvent(),
      origin: null,
      headers: {
        "x-github-event": "issues",
        "x-hub-signature-256": await sign(p.secret, JSON.stringify(issueEvent())),
      },
    });
    expect(slashed.body).toMatchObject({ duplicate: true });

    const replay = await p.deliver("issues", issueEvent());
    expect(replay.body).toMatchObject({ duplicate: true, changed: 1 });
    expect((await p.sql("SELECT count(*) AS n FROM work_items WHERE project_id = ?", p.projectId))[0]!.n).toBe(1);

    await p.deliver("issues", issueEvent("closed", "Checkout fails on Safari"));
    const [closed] = await p.sql(
      "SELECT w.name, s.state_group FROM work_items w JOIN states s ON s.id = w.state_id WHERE w.id = ?",
      item!.id
    );
    expect(closed).toEqual({ name: "Checkout fails on Safari", state_group: "completed" });
    // The history names GitHub, not the person whose connection it came through.
    const actors = await p.sql("SELECT DISTINCT actor_id FROM work_item_activities WHERE work_item_id = ?", item!.id);
    expect(actors).toEqual([{ actor_id: "github" }]);
    expect(await p.sql("SELECT DISTINCT owned_by FROM description_versions WHERE work_item_id = ?", item!.id)).toEqual([
      { owned_by: "github" },
    ]);

    const comment = {
      repository: { full_name: "acme/shop" },
      issue: { id: 9001, title: "x" },
      comment: { id: 77, body: "Fixed in <main>" },
    };
    expect((await p.deliver("issue_comment", comment)).body).toMatchObject({ changed: 1 });
    await p.deliver("issue_comment", { ...comment, extra: "redelivery with another body" });
    expect(await p.sql("SELECT body_html FROM comments WHERE work_item_id = ?", item!.id)).toEqual([
      { body_html: "<p>From github</p><p>Fixed in &lt;main&gt;</p>" },
    ]);
    const deliveries = await p.sql("SELECT event FROM agile_deliveries WHERE integration_id = ?", p.integrationId);
    expect(deliveries.map((row) => row.event).toSorted()).toEqual(["comment", "comment", "issue", "issue"]);
  });

  it("refuses a request that is unsigned, forged, for another repository or signed the wrong way", async () => {
    const p = await setup();
    const body = issueEvent();
    const count = async () =>
      (await p.sql("SELECT count(*) AS n FROM work_items WHERE project_id = ?", p.projectId))[0]!.n;
    const refused = async (headers: Record<string, string>, payload: unknown = body) => {
      const result = await p.deliver("issues", payload, headers);
      return [result.status, result.body.error];
    };
    expect(await refused({ "x-github-event": "issues" })).toEqual([403, "invalid_webhook_signature"]);
    expect(
      await refused({
        "x-github-event": "issues",
        "x-hub-signature-256": await sign("wrong-secret", JSON.stringify(body)),
      })
    ).toEqual([403, "invalid_webhook_signature"]);
    // A signature for one body does not cover another.
    const other = issueEvent("open", "Injected");
    expect(
      await refused(
        { "x-github-event": "issues", "x-hub-signature-256": await sign(p.secret, JSON.stringify(body)) },
        other
      )
    ).toEqual([403, "invalid_webhook_signature"]);
    // GitLab's way of proving itself is not accepted on a GitHub connection.
    expect(await refused({ "x-gitlab-token": p.secret })).toEqual([403, "invalid_webhook_signature"]);
    const elsewhere = issueEvent("open", "Checkout fails", "evil/fork");
    expect(
      await refused(
        { "x-github-event": "issues", "x-hub-signature-256": await sign(p.secret, JSON.stringify(elsewhere)) },
        elsewhere
      )
    ).toEqual([403, "repository_mismatch"]);
    // A signature made for this connection is worth nothing on another workspace or connection.
    const wrongPath = await callJson<Record<string, unknown>>(`/api/agile-hooks/${p.workspace.id}/${uuid()}`, {
      body,
      origin: null,
      headers: { "x-github-event": "issues", "x-hub-signature-256": await sign(p.secret, JSON.stringify(body)) },
    });
    expect([wrongPath.status, wrongPath.body.error]).toEqual([403, "invalid_webhook_signature"]);
    expect(await count()).toBe(0);
  });

  it("stops accepting deliveries once the connection's owner is no longer a project admin", async () => {
    const p = await setup();
    await p.sql(
      "UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?",
      ROLE.MEMBER,
      p.projectId,
      p.member.id
    );
    const result = await p.deliver("issues", issueEvent());
    expect([result.status, result.body.error]).toEqual([403, "connection_owner_not_admin"]);
  });

  it("a pull request is linked on every work item it names, and a merge moves them to done", async () => {
    const p = await setup();
    const { itemId: named } = await p.createItem(p.member, { name: "Login" });
    const { itemId: branch } = await p.createItem(p.member, { name: "Signup" });
    const linksOf = (itemId: string) => p.sql("SELECT title, url FROM work_item_links WHERE work_item_id = ?", itemId);

    const opened = await p.deliver("pull_request", pr("opened", false));
    expect(opened.body).toMatchObject({
      processed: true,
      changed: 2,
      skipped_commands: [{ reference: "ALP-99", reason: "unknown item" }],
    });
    // Named in the title, and in the branch name.
    expect(await linksOf(named)).toEqual([
      { title: "PR #7 · open · Fix ALP-1 and more", url: "https://github.com/acme/shop/pull/7" },
    ]);
    expect(await linksOf(branch)).toHaveLength(1);
    // An open pull request starts the work it names (as in Linear).
    const startedOf = async (itemId: string) =>
      (
        await p.sql("SELECT s.state_group FROM work_items w JOIN states s ON s.id = w.state_id WHERE w.id = ?", itemId)
      )[0]!.state_group;
    expect(await startedOf(named)).toBe("started");

    await p.deliver("pull_request", pr("closed", true, "closed"));
    // The same link is updated, not added again.
    expect(await linksOf(named)).toEqual([
      { title: "PR #7 · merged · Fix ALP-1 and more", url: "https://github.com/acme/shop/pull/7" },
    ]);
    const groupOf = async (itemId: string) =>
      (
        await p.sql("SELECT s.state_group FROM work_items w JOIN states s ON s.id = w.state_id WHERE w.id = ?", itemId)
      )[0]!.state_group;
    expect(await groupOf(named)).toBe("completed");
    expect(await groupOf(branch)).toBe("completed");
  });

  it("accepts Gogs deliveries signed with its plain hex signature, read like GitHub's", async () => {
    const p = await setup("gogs");
    const gogsHeaders = async (event: string, payload: unknown, secret = p.secret) => ({
      "x-gogs-event": event,
      "x-gogs-signature": (await sign(secret, JSON.stringify(payload))).replace("sha256=", ""),
    });
    const made = await p.deliver("issues", issueEvent(), await gogsHeaders("issues", issueEvent()));
    expect(made.status).toBe(200);
    expect(await p.sql("SELECT name FROM work_items WHERE project_id = ?", p.projectId)).toEqual([
      { name: "Checkout fails" },
    ]);
    // A forged Gogs signature is refused like any other.
    const forged = await p.deliver(
      "issues",
      issueEvent("closed"),
      await gogsHeaders("issues", issueEvent("closed"), "x")
    );
    expect([forged.status, forged.body.error]).toEqual([403, "invalid_webhook_signature"]);
  });

  it("reads GitLab merge requests and Bitbucket pull requests the same way", async () => {
    const gitlab = await setup("gitlab", "acme/api");
    const { itemId } = await gitlab.createItem(gitlab.member, { name: "One" });
    await gitlab.deliver(
      "",
      {
        object_kind: "merge_request",
        project: { path_with_namespace: "acme/api" },
        object_attributes: {
          iid: 3,
          title: "ALP-1 tidy",
          description: "",
          url: "https://gitlab.com/acme/api/-/merge_requests/3",
          state: "opened",
          source_branch: "tidy",
        },
      },
      { "x-gitlab-token": gitlab.secret }
    );
    expect(await gitlab.sql("SELECT title FROM work_item_links WHERE work_item_id = ?", itemId)).toEqual([
      { title: "PR #3 · open · ALP-1 tidy" },
    ]);

    const bitbucket = await setup("bitbucket", "acme/web");
    const { itemId: bbItem } = await bitbucket.createItem(bitbucket.member, { name: "Two" });
    const body = {
      repository: { full_name: "acme/web" },
      pullrequest: {
        id: 11,
        title: "Polish",
        description: "Closes ALP-1",
        state: "DECLINED",
        links: { html: { href: "https://bitbucket.org/acme/web/pull-requests/11" } },
        source: { branch: { name: "polish" } },
      },
    };
    await bitbucket.deliver("", body, {
      "x-event-key": "pullrequest:rejected",
      "x-hub-signature": await sign(bitbucket.secret, JSON.stringify(body)),
    });
    expect(await bitbucket.sql("SELECT title FROM work_item_links WHERE work_item_id = ?", bbItem)).toEqual([
      { title: "PR #11 · closed · Polish" },
    ]);
  });

  it("a GitLab push moves the work its commit messages name, within the workflow", async () => {
    const p = await setup("gitlab", "acme/api");
    const { itemId: first } = await p.createItem(p.member, { name: "One" });
    const { itemId: second } = await p.createItem(p.member, { name: "Two" });
    const states = await p.sql("SELECT id, name, state_group FROM states WHERE project_id = ?", p.projectId);
    const started = states.find((state) => state.state_group === "started")!;
    const done = states.find((state) => state.state_group === "completed")!;
    const send = (payload: unknown) => p.deliver("", payload, { "x-gitlab-token": p.secret });

    const moved = await send(
      push([
        `Start ALP-1 #${slug(started.name)}`,
        `ALP-2 #${slug(done.name)} and ALP-99 #${slug(done.name)}`,
        "ALP-1 #nowhere",
      ])
    );
    expect(moved.body).toMatchObject({
      processed: true,
      changed: 1,
      skipped_commands: [
        // The later commit wins for ALP-1, and names a state that does not exist.
        { reference: "ALP-1", state: "nowhere", reason: "unknown state" },
        { reference: "ALP-99", state: slug(done.name), reason: "unknown item" },
      ],
    });
    const stateOf = async (itemId: string) =>
      (await p.sql("SELECT state_id FROM work_items WHERE id = ?", itemId))[0]!.state_id;
    expect(await stateOf(second)).toBe(done.id);
    expect(await stateOf(first)).not.toBe(started.id);

    // A classification's workflow limits where a commit may move its work.
    expectCommitted(
      await p.run(
        p.member,
        op("agile_config", "create", uuid(), { project_id: p.projectId, version: 0, workflows: { story: [done.id] } })
      )
    );
    const limited = await send(push([`ALP-1 #${slug(started.name)}`]));
    expect(limited.body).toMatchObject({
      changed: 0,
      skipped_commands: [{ reference: "ALP-1", state: slug(started.name), reason: "outside workflow" }],
    });
    // A GitHub signature is not accepted on a GitLab connection.
    const body = push(["ALP-1 #done"]);
    const wrong = await p.deliver("push", body, {
      "x-github-event": "push",
      "x-hub-signature-256": await sign(p.secret, JSON.stringify(body)),
    });
    expect([wrong.status, wrong.body.error]).toEqual([403, "invalid_webhook_signature"]);
  });
});

describe("reviews", () => {
  type TReview = Record<string, unknown> & { id: string; reviewers: { name: string; state: string }[] };
  const reader = (p: Awaited<ReturnType<typeof setup>>) => {
    const base = `/api/workspaces/${p.workspace.slug}/pull-requests`;
    const list = async (actor: TTestUser) =>
      (
        await callJson<{ pull_requests: TReview[]; usernames: Record<string, string>; connected: string[] }>(base, {
          token: actor.token,
        })
      ).body;
    const detail = (actor: TTestUser, id: string) =>
      callJson<TReview & { description_html: string; work_items: { name: string }[] }>(`${base}/${id}`, {
        token: actor.token,
      });
    const states = async () =>
      Object.fromEntries((await list(p.member)).pull_requests[0]!.reviewers.map((r) => [r.name, r.state]));
    return { list, detail, states };
  };
  const full = (at: string, extra: Record<string, unknown> = {}, action = "opened") => {
    const payload = pr(action, false);
    return {
      ...payload,
      pull_request: {
        ...payload.pull_request,
        body: "<!-- template -->\n## Why\n\n<script>alert(1)</script> [bad](javascript:alert(1)) [docs](https://example.com)",
        user: { login: "alice-dev", avatar_url: "https://avatars.example.com/1" },
        base: { ref: "main" },
        additions: 12,
        deletions: 3,
        changed_files: 2,
        requested_reviewers: [{ login: "bob-dev", avatar_url: "" }],
        requested_teams: [{ name: "Platform" }],
        created_at: "2026-12-01T10:00:00Z",
        updated_at: at,
        ...extra,
      },
    };
  };

  it("keeps a pull request, its reviewers and its linked work, for project members only", async () => {
    const p = await setup();
    const { list, detail } = reader(p);
    await p.createItem(p.member, { name: "Login" });
    await p.deliver("pull_request", full("2026-12-01T10:00:00Z"));

    const seen = await list(p.member2);
    expect(seen.connected).toEqual(["github"]);
    expect(seen.pull_requests).toHaveLength(1);
    expect(seen.pull_requests[0]).toMatchObject({
      number: "7",
      status: "open",
      draft: false,
      author: "alice-dev",
      head: "alp-2-signup",
      base: "main",
      additions: 12,
      deletions: 3,
      files: 2,
      work_item_keys: ["ALP-1"],
    });
    expect((await list(p.guest)).pull_requests).toEqual([]);

    const id = seen.pull_requests[0]!.id;
    const { body } = await detail(p.member2, id);
    expect(body.work_items.map((item) => item.name)).toEqual(["Login"]);
    expect(body.description_html).toContain("<h2>Why</h2>");
    expect(body.description_html).toContain('rel="noopener noreferrer nofollow"');
    expect(body.description_html).not.toMatch(/<script|href="javascript|template/);
    expect((await detail(p.guest, id)).status).toBe(404);
    expect((await detail(p.outsider, id)).status).not.toBe(200);

    // It goes with its connection.
    expectCommitted(await p.run(p.member, op("agile_integration", "delete", p.integrationId)));
    expect((await list(p.member)).pull_requests).toEqual([]);
  });

  it("follows reviews, and an older delivery arriving late changes nothing", async () => {
    const p = await setup();
    const { list, states } = reader(p);
    const review = (at: string, state: string, login: string) => ({
      ...full(at, { requested_reviewers: [], requested_teams: [{ name: "Platform" }] }, "submitted"),
      review: { state, user: { login, avatar_url: "" } },
    });
    await p.deliver("pull_request", full("2026-12-01T10:00:00Z"));
    expect(await states()).toEqual({ "bob-dev": "pending", "Platform (team)": "pending" });
    await p.deliver("pull_request_review", review("2026-12-01T11:00:00Z", "approved", "bob-dev"));
    // A comment after an approval leaves the approval; the author is never their own reviewer.
    await p.deliver("pull_request_review", review("2026-12-01T12:00:00Z", "commented", "bob-dev"));
    await p.deliver("pull_request_review", review("2026-12-01T12:01:00Z", "commented", "alice-dev"));
    expect(await states()).toEqual({ "bob-dev": "approved", "Platform (team)": "pending" });
    await p.deliver("pull_request", full("2026-12-01T10:30:00Z", { title: "Old title" }, "edited"));
    expect((await list(p.member)).pull_requests[0]).toMatchObject({ title: "Fix ALP-1 and more" });
    expect(await states()).toMatchObject({ "bob-dev": "approved" });
  });

  it("keeps the latest commit's check results, and forgets them at the next commit", async () => {
    const p = await setup();
    const { list } = reader(p);
    const [first, second] = ["a".repeat(40), "b".repeat(40)];
    const suite = (id: number, conclusion: string, head_sha = first) => ({
      repository: { full_name: "acme/shop" },
      check_suite: { id, head_sha, conclusion, status: "completed", app: { name: "GitHub Actions" } },
    });
    const states = async () => (await list(p.member)).pull_requests[0]!.checks as { name: string; state: string }[];
    await p.deliver("pull_request", full("2026-12-01T10:00:00Z", { head: { ref: "alp-2-signup", sha: first } }));
    await p.deliver("check_suite", suite(1, "failure"));
    // Another workflow passing does not hide the failure; a re-run of the first replaces it.
    await p.deliver("check_suite", suite(2, "success"));
    expect((await states()).map((check) => check.state)).toEqual(["failed", "passed"]);
    await p.deliver("check_suite", suite(1, "success"));
    await p.deliver("check_suite", suite(3, "failure", second));
    expect((await states()).map((check) => check.state)).toEqual(["passed", "passed"]);
    await p.deliver("pull_request", full("2026-12-01T11:00:00Z", { head: { ref: "alp-2-signup", sha: second } }));
    expect(await states()).toEqual([]);
    await p.deliver("status", {
      repository: { full_name: "acme/shop" },
      sha: second,
      context: "ci/lint",
      state: "pending",
    });
    expect(await states()).toEqual([{ name: "ci/lint", state: "running" }]);
  });

  it("reads GitLab and Bitbucket reviewers", async () => {
    const gitlab = await setup("gitlab", "acme/api");
    await gitlab.deliver(
      "",
      {
        object_kind: "merge_request",
        user: { id: 4, username: "alice-gl", avatar_url: "" },
        project: { path_with_namespace: "acme/api" },
        reviewers: [
          { username: "bob-gl", state: "approved" },
          { username: "cara-gl", state: "unreviewed" },
        ],
        object_attributes: {
          iid: 3,
          author_id: 4,
          action: "open",
          title: "Faster checkout",
          url: "https://gitlab.com/acme/api/-/merge_requests/3",
          state: "opened",
          source_branch: "fast",
          target_branch: "main",
          description: "",
        },
      },
      { "x-gitlab-token": gitlab.secret }
    );
    expect((await reader(gitlab).list(gitlab.member)).pull_requests[0]).toMatchObject({
      author: "alice-gl",
      base: "main",
      additions: null,
    });
    expect(await reader(gitlab).states()).toEqual({ "bob-gl": "approved", "cara-gl": "pending" });

    const bitbucket = await setup("bitbucket", "acme/web");
    const body = {
      repository: { full_name: "acme/web" },
      pullrequest: {
        id: 11,
        title: "New footer",
        description: "",
        state: "OPEN",
        links: { html: { href: "https://bitbucket.org/acme/web/pull-requests/11" } },
        source: { branch: { name: "footer" } },
        destination: { branch: { name: "main" } },
        author: { nickname: "alice-bb" },
        participants: [
          { role: "REVIEWER", state: "changes_requested", user: { nickname: "bob-bb" } },
          { role: "PARTICIPANT", state: null, user: { nickname: "passer-by" } },
        ],
      },
    };
    await bitbucket.deliver("", body, {
      "x-event-key": "pullrequest:changes_request_created",
      "x-hub-signature": await sign(bitbucket.secret, JSON.stringify(body)),
    });
    expect(await reader(bitbucket).states()).toEqual({ "bob-bb": "changes" });
  });

  it("each person keeps their own account name per code host", async () => {
    const p = await setup();
    const save = (actor: TTestUser, body: unknown) =>
      call(`/api/workspaces/${p.workspace.slug}/code-username`, { method: "PUT", token: actor.token, body });
    expect((await save(p.member, { provider: "github", username: " @alice-dev " })).status).toBe(204);
    expect((await save(p.member, { provider: "nowhere", username: "x" })).status).toBe(400);
    expect((await reader(p).list(p.member)).usernames).toEqual({ github: "alice-dev" });
    expect((await reader(p).list(p.member2)).usernames).toEqual({});
    await save(p.member, { provider: "github", username: "" });
    expect((await reader(p).list(p.member)).usernames).toEqual({});
  });
});
