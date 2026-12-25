// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What a review of the server found: deleted private things in catch-up, standalone docs not going
// out live, parent loops, addresses that outlive what they show, and unbounded requests and emails.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { DEFAULT_MAIL_DAILY_LIMIT } from "../src/auth/auth-do";
import { authStub } from "../src/auth/stub";
import { MAX_JSON_BYTES } from "../src/http";
import { exportKey } from "../src/ops/backup";
import { SyncEngine } from "../src/workspace/sync/engine";
import { call, callJson, uniqueEmail } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

/** The logged operations about one row that a returning copy of this person's data receives. */
const replayed = async (p: TProject, userId: string, entityId: string) =>
  runInDurableObject(p.stub, (_instance, state) =>
    new SyncEngine(state.storage)
      .opsSince(userId, 0, 10_000)
      .filter((logged) => logged.entityId === entityId)
      .map((logged) => logged.type)
  );

const authSql = (query: string, ...bindings: unknown[]) =>
  runInDurableObject(authStub(env), (_instance, state) => state.storage.sql.exec(query, ...bindings).toArray());

describe("catching up after a private thing was deleted", () => {
  it("replays only the delete of a private doc, in a project or standalone", async () => {
    const p = await setupProject();
    for (const project_id of [p.projectId, null]) {
      const pageId = uuid();
      // oxlint-disable-next-line no-await-in-loop -- in order
      expectCommitted(await p.run(p.member, op("page", "create", pageId, { project_id, name: "Salaries", access: 1 })));
      // oxlint-disable-next-line no-await-in-loop
      expectCommitted(await p.run(p.member, op("page", "update", pageId, { archived_at: 1 })));
      // oxlint-disable-next-line no-await-in-loop
      expect(await replayed(p, p.member2.id, pageId)).toEqual([]);
      // oxlint-disable-next-line no-await-in-loop
      expectCommitted(await p.run(p.member, op("page", "delete", pageId)));
      // oxlint-disable-next-line no-await-in-loop
      expect(await replayed(p, p.member2.id, pageId)).toEqual(["delete"]);
    }
  });

  it("replays only the delete of a private view and of a secret project", async () => {
    const p = await setupProject();
    const viewId = uuid();
    expectCommitted(
      await p.run(p.member, op("view", "create", viewId, { project_id: p.projectId, name: "Mine", access: 0 }))
    );
    expectCommitted(await p.run(p.member, op("view", "delete", viewId)));
    expect(await replayed(p, p.member2.id, viewId)).toEqual(["delete"]);

    const secretId = uuid();
    expectCommitted(
      await p.run(p.member, op("project", "create", secretId, { name: "Takeover", identifier: "SEC", network: 0 }))
    );
    expect(await replayed(p, p.outsider.id, secretId)).toEqual([]);
    expectCommitted(await p.run(p.member, op("project", "delete", secretId)));
    expect(await replayed(p, p.outsider.id, secretId)).toEqual(["delete"]);
  });
});

describe("docs", () => {
  it("send a standalone doc's changes to the workspace live, and a private one's only to its owner", async () => {
    const p = await setupProject();
    const create = (access: number) =>
      p.run(p.member, op("page", "create", uuid(), { project_id: null, name: "Handbook", access }));
    const open = expectCommitted(await create(0)).ops[0]!.audience;
    for (const user of [p.admin, p.member, p.member2, p.outsider]) expect(open.has(user.id)).toBe(true);
    expect([...expectCommitted(await create(1)).ops[0]!.audience]).toEqual([p.member.id]);
  });

  it("refuse a parent that sits below them", async () => {
    const p = await setupProject();
    const [a, b, c] = [uuid(), uuid(), uuid()];
    const create = (id: string, parent_id?: string) =>
      p.run(
        p.member,
        op("page", "create", id, { project_id: p.projectId, name: "Doc", ...(parent_id && { parent_id }) })
      );
    expectCommitted(await create(a));
    expectCommitted(await create(b, a));
    expectCommitted(await create(c, b));
    for (const parent_id of [a, b, c]) {
      // oxlint-disable-next-line no-await-in-loop -- in order
      expectRejected(await p.run(p.member, op("page", "update", a, { parent_id })), 400, "invalid_field");
    }
    expectCommitted(await p.run(p.member, op("page", "update", c, { parent_id: a })));
  });
});

describe("addresses that outlive what they show", () => {
  it("forgets a deleted project's public address and Discover entry", async () => {
    const p = await setupProject();
    const path = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/publish`;
    const made = await callJson<{ publish: { anchor: string } }>(path, {
      token: p.admin.token,
      body: { is_discoverable: true },
    });
    const { anchor } = made.body.publish;
    const listed = () => authSql("SELECT 1 AS n FROM public_directory WHERE anchor = ?", anchor);
    await expect.poll(listed).toHaveLength(1);
    expectCommitted(await p.run(p.member, op("project", "delete", p.projectId)));
    await expect.poll(() => authStub(env).resolveAnchor(anchor)).toBeNull();
    expect(await listed()).toEqual([]);
  });

  it("deletes a workspace's emailed exports with it", async () => {
    const p = await setupProject();
    const key = exportKey(p.workspace.id, "a".repeat(32));
    await env.FILES.put(key, "export");
    const deleted = await call(`/api/workspaces/${p.workspace.slug}`, { method: "DELETE", token: p.admin.token });
    expect(deleted.status).toBeLessThan(300);
    expect(await env.FILES.head(key)).toBeNull();
  });
});

describe("limits", () => {
  it("does not wake a workspace that does not exist for an inbound address", async () => {
    const workspaceId = uuid();
    const path = `/api/inbound/${workspaceId}/${uuid()}/${"0".repeat(48)}`;
    expect((await call(path, { origin: null, body: { title: "x" } })).status).toBe(404);
    expect(await authStub(env).workspaceExists(workspaceId)).toBe(false);
  });

  it("counts a body that does not say its length", async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const raw = new ReadableStream({
      pull(controller) {
        if (sent++ > MAX_JSON_BYTES / chunk.byteLength) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const headers = { "content-type": "application/json" };
    expect((await call("/api/auth/login", { method: "POST", raw, headers })).status).toBe(413);
  });

  it("answers a badly encoded data key with 400", async () => {
    const p = await setupProject();
    expect((await call("/api/users/me/data/%zz", { token: p.member.token })).status).toBe(400);
  });

  it("keeps a quarter of the day's emails for sign-in links, and repeats an invitation five times a day", async () => {
    const p = await setupProject();
    const key = `mail:${new Date().toISOString().slice(0, 10)}`;
    const invite = (email: string) =>
      callJson(`/api/workspaces/${p.workspace.slug}/invites`, { token: p.admin.token, body: { email, role: 15 } });
    const email = uniqueEmail("invitee");
    for (let i = 0; i < 5; i++) {
      // oxlint-disable-next-line no-await-in-loop -- counted in order
      expect((await invite(email)).status).toBeLessThan(300);
    }
    expect((await invite(email)).status).toBe(429);

    await authSql(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = excluded.count`,
      key,
      Math.floor(Date.now() / 1000),
      Math.floor(DEFAULT_MAIL_DAILY_LIMIT * 0.75)
    );
    expect(await invite(uniqueEmail("late"))).toMatchObject({ status: 503, body: { error: "email_quota_exhausted" } });
    expect((await call("/api/auth/magic-link", { body: { email: p.member.email } })).status).toBeLessThan(300);
    await authSql("DELETE FROM rate_limits WHERE key = ?", key);
  });
});

describe("the REST API", () => {
  it("answers for a secret project as if it did not exist, and keeps plain text as text", async () => {
    const p = await setupProject();
    const secretId = uuid();
    expectCommitted(
      await p.run(p.member, op("project", "create", secretId, { name: "Takeover", identifier: "SEC", network: 0 }))
    );
    const base = `/api/v1/workspaces/${p.workspace.slug}/projects`;
    for (const path of ["SEC", "SEC/work-items", "SEC/states", "NOPE", "NOPE/states"]) {
      // oxlint-disable-next-line no-await-in-loop -- few
      expect(await callJson(`${base}/${path}`, { token: p.outsider.token })).toMatchObject({
        status: 404,
        body: { error: "project_not_found" },
      });
    }
    const made = await callJson(`${base}/${p.projectId}/work-items`, {
      token: p.member.token,
      body: { name: "Compare", description: "1 < 2 && <script>" },
    });
    expect(made.status).toBe(201);
    expect(await p.sql("SELECT description_html AS html FROM work_items WHERE name = 'Compare'")).toEqual([
      { html: "<p>1 &lt; 2 &amp;&amp; &lt;script&gt;</p>" },
    ]);
  });
});
