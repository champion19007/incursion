// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { CLIENT_SCHEMA_VERSION } from "@incursion/edge-sync";
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub, workspaceStub } from "../src/auth/stub";
import { ROLE } from "../src/workspace/permissions";
import { WORKSPACE_SCHEMA_VERSION } from "../src/workspace/schema";
import { MAX_OPS_MESSAGE_CHARS, opsMessages, type WorkspaceDO } from "../src/workspace/workspace-do";
import { addMember, call, callJson, capturedMagicToken, connect, createWorkspace, ORIGIN, signup } from "./helpers";

describe("ops messages", () => {
  it("splits a large catch-up into frames under the limit, keeping every op in order", () => {
    const ops = Array.from({ length: 30 }, (_, i) => JSON.stringify({ seq: i, body: "x".repeat(60_000) }));
    const messages = opsMessages(ops);
    expect(messages.length).toBeGreaterThan(1);
    for (const m of messages) expect(m.length).toBeLessThan(MAX_OPS_MESSAGE_CHARS + 100);
    const seqs = messages.flatMap((m) => (JSON.parse(m) as { ops: { seq: number }[] }).ops.map((op) => op.seq));
    expect(seqs).toEqual(ops.map((_, i) => i));
  });
});

const hello = (clientId: string) => ({ type: "hello", clientId, lastSeq: 0 });

const twoMembers = async () => {
  const alice = await signup("alice");
  const bob = await signup("bob");
  const workspace = await createWorkspace(alice);
  await addMember(workspace.slug, alice, bob, ROLE.MEMBER);
  return { alice, bob, slug: workspace.slug };
};

describe("workspace WebSocket", () => {
  it("welcomes a member with the schema version and current presence", async () => {
    const { alice, slug } = await twoMembers();
    const { status, client } = await connect(slug, alice);
    expect(status).toBe(101);
    client!.send(hello("alice-tab-1"));
    const welcome = await client!.next((m) => m.type === "welcome");
    expect(welcome).toMatchObject({
      protocol: 2,
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      seq: 0,
      catchUp: "none",
      userId: alice.id,
      role: ROLE.ADMIN,
      presence: [{ userId: alice.id, clientId: "alice-tab-1" }],
    });
    client!.close();
  });

  it("sends a page with older client code to reload, and welcomes current and unversioned pages", async () => {
    const { alice, slug } = await twoMembers();
    const old = (await connect(slug, alice)).client!;
    old.send({ ...hello("alice-tab-1"), schema: CLIENT_SCHEMA_VERSION - 1 });
    expect(await old.next((m) => m.type === "reload")).toEqual({ type: "reload" });
    old.close();

    const current = (await connect(slug, alice)).client!;
    current.send({ ...hello("alice-tab-2"), schema: CLIENT_SCHEMA_VERSION });
    expect(await current.next((m) => m.type === "welcome")).toMatchObject({ type: "welcome" });
    current.close();

    const unversioned = (await connect(slug, alice)).client!;
    unversioned.send(hello("alice-tab-3"));
    expect(await unversioned.next((m) => m.type === "welcome")).toMatchObject({ type: "welcome" });
    unversioned.close();
  });

  it("two clients see each other join and leave within a second", async () => {
    const { alice, bob, slug } = await twoMembers();
    const a = (await connect(slug, alice)).client!;
    a.send(hello("alice-tab-1"));
    await a.next((m) => m.type === "welcome");

    const started = Date.now();
    const b = (await connect(slug, bob)).client!;
    b.send(hello("bob-tab-1"));
    const welcome = await b.next((m) => m.type === "welcome");
    expect(welcome.presence).toEqual(
      expect.arrayContaining([
        { userId: alice.id, clientId: "alice-tab-1" },
        { userId: bob.id, clientId: "bob-tab-1" },
      ])
    );
    expect(await a.next((m) => m.type === "presence" && m.event === "join")).toMatchObject({ userId: bob.id });
    expect(Date.now() - started).toBeLessThan(1000);

    b.close();
    expect(await a.next((m) => m.type === "presence" && m.event === "leave")).toMatchObject({ clientId: "bob-tab-1" });
    a.close();
  });

  it("answers ping and rejects malformed frames", async () => {
    const { alice, slug } = await twoMembers();
    const client = (await connect(slug, alice)).client!;
    client.send({ type: "ping" });
    await client.next((m) => m.type === "pong");
    client.send("not json");
    expect(await client.next((m) => m.type === "error")).toMatchObject({ code: "bad_message" });
    client.send({ type: "hello", clientId: "x" });
    expect(await client.next((m) => m.type === "error")).toMatchObject({ code: "bad_message" });
    client.close();
  });

  it("refuses outsiders, anonymous users and other origins", async () => {
    const { slug } = await twoMembers();
    const outsider = await signup("outsider");
    expect((await connect(slug, outsider)).status).toBe(403);
    expect((await connect(slug, { token: "garbage" })).status).toBe(401);
    const { alice } = await twoMembers();
    expect((await connect(slug, alice, "https://evil.example")).status).toBe(403);
    expect((await call(`/api/workspaces/${slug}/ws`, { token: alice.token })).status).toBe(426);
  });

  it("disconnects a member the moment they are removed, and tells others", async () => {
    const { alice, bob, slug } = await twoMembers();
    const a = (await connect(slug, alice)).client!;
    a.send(hello("alice-tab-1"));
    await a.next((m) => m.type === "welcome");
    const b = (await connect(slug, bob)).client!;
    b.send(hello("bob-tab-1"));
    await b.next((m) => m.type === "welcome");
    await a.next((m) => m.type === "presence" && m.event === "join");

    await call(`/api/workspaces/${slug}/members/${bob.id}`, { method: "DELETE", token: alice.token });
    expect(await b.closed()).toMatchObject({ code: 4003 });
    expect(await a.next((m) => m.type === "presence" && m.event === "leave")).toMatchObject({ userId: bob.id });
    expect((await connect(slug, bob)).status).toBe(403);
    a.close();
  });

  it("pushes role changes to the affected member", async () => {
    const { alice, bob, slug } = await twoMembers();
    const b = (await connect(slug, bob)).client!;
    b.send(hello("bob-tab-1"));
    await b.next((m) => m.type === "welcome");
    await call(`/api/workspaces/${slug}/members/${bob.id}`, {
      method: "PATCH",
      token: alice.token,
      body: { role: ROLE.GUEST },
    });
    expect(await b.next((m) => m.type === "role")).toMatchObject({ role: ROLE.GUEST });
    b.close();
  });
});

describe("sockets of an ended session or API token", () => {
  const PASSWORD = "a-strong-password";

  /** One person signed in twice, with a sync and a live docs socket from each session. */
  const twoSessions = async () => {
    const person = await signup("person", PASSWORD);
    const { slug } = await createWorkspace(person);
    const login = await callJson<{ token: string }>("/api/auth/login", {
      body: { email: person.email, password: PASSWORD },
    });
    const kept = person.token;
    const ended = login.body.token;
    const open = async (token: string) => {
      const sync = await connect(slug, { token });
      const doc = await connect(slug, { token }, ORIGIN, `/collaboration?workspaceSlug=${slug}`);
      expect([sync.status, doc.status]).toEqual([101, 101]);
      return [sync.client!, doc.client!];
    };
    return { slug, kept, ended, open };
  };

  const endings: [name: string, end: (kept: string, ended: string) => Promise<Response>][] = [
    ["logout", (_kept, ended) => call("/api/auth/logout", { method: "POST", token: ended })],
    ["sign out others", (kept) => call("/api/auth/sessions/revoke-others", { method: "POST", token: kept })],
    [
      "a password change",
      (kept) =>
        call("/api/auth/password", {
          token: kept,
          body: { currentPassword: PASSWORD, newPassword: "another-strong-password" },
        }),
    ],
    [
      "signing out one session",
      async (kept) => {
        const { body } = await callJson<{ sessions: { id: string; current: boolean }[] }>("/api/auth/sessions", {
          token: kept,
        });
        const other = body.sessions.find((session) => !session.current)!;
        return call(`/api/auth/sessions/${other.id}`, { method: "DELETE", token: kept });
      },
    ],
  ];

  it.each(endings)("%s closes them and leaves the person's other session connected", async (_name, end) => {
    const { slug, kept, ended, open } = await twoSessions();
    const keptSockets = await open(kept);
    const endedSockets = await open(ended);
    expect((await end(kept, ended)).ok).toBe(true);

    expect(await Promise.all(endedSockets.map((socket) => socket.closed()))).toMatchObject([
      { code: 4003 },
      { code: 4003 },
    ]);
    expect(await Promise.all(keptSockets.map((socket) => socket.closed(50)))).toEqual([null, null]);
    keptSockets[0]!.send({ type: "ping" });
    await keptSockets[0]!.next((m) => m.type === "pong");

    // The Worker still has the ended session cached; a new socket must not get in through that.
    expect((await connect(slug, { token: ended })).status).toBe(401);
    expect((await connect(slug, { token: ended }, ORIGIN, `/collaboration?workspaceSlug=${slug}`)).status).toBe(401);
    for (const socket of keptSockets) socket.close();
  });

  it("ignores what a client sends after its socket was closed", async () => {
    const { alice, bob, slug } = await twoMembers();
    const watcher = (await connect(slug, bob)).client!;
    watcher.send(hello("bob-tab-1"));
    await watcher.next((m) => m.type === "welcome");
    await connect(slug, alice);
    const { body } = await callJson<{ sessions: { id: string }[] }>("/api/auth/sessions", { token: alice.token });
    const workspace = await authStub(env).resolveWorkspace(slug);

    // The test client answers a close at once and cannot send after it, so the message is handed over here.
    await runInDurableObject(workspaceStub(env, workspace!.id), async (instance: WorkspaceDO, state) => {
      const [socket] = state.getWebSockets(alice.id);
      await instance.closeSockets(alice.id, [body.sessions[0]!.id]);
      await instance.webSocketMessage(socket!, JSON.stringify(hello("alice-tab-1")));
    });
    await expect(watcher.next((m) => m.clientId === "alice-tab-1", 300)).rejects.toThrow("timed out");
    watcher.close();
  });

  it("leaves sockets opened with an API token connected", async () => {
    const { slug, kept, ended, open } = await twoSessions();
    const created = await callJson<{ token: string }>("/api/users/api-tokens/", {
      token: kept,
      body: { label: "script" },
    });
    const scriptSockets = await open(created.body.token);
    const endedSockets = await open(ended);
    await call("/api/auth/sessions/revoke-others", { method: "POST", token: kept });

    expect(await Promise.all(endedSockets.map((socket) => socket.closed()))).toMatchObject([
      { code: 4003 },
      { code: 4003 },
    ]);
    expect(await Promise.all(scriptSockets.map((socket) => socket.closed(50)))).toEqual([null, null]);
    expect((await connect(slug, created.body)).status).toBe(101);
    for (const socket of scriptSockets) socket.close();
  });

  it("deleting an API token closes its sockets and no others", async () => {
    const { slug, kept, open } = await twoSessions();
    const makeToken = async (label: string) =>
      (await callJson<{ id: string; token: string }>("/api/users/api-tokens/", { token: kept, body: { label } })).body;
    const [deleted, other] = [await makeToken("deleted"), await makeToken("other")];
    const deletedSockets = await open(deleted.token);
    const otherSockets = [...(await open(other.token)), ...(await open(kept))];
    await call(`/api/users/api-tokens/${deleted.id}/`, { method: "DELETE", token: kept });

    expect(await Promise.all(deletedSockets.map((socket) => socket.closed()))).toMatchObject([
      { code: 4003 },
      { code: 4003 },
    ]);
    expect(await Promise.all(otherSockets.map((socket) => socket.closed(50)))).toEqual([null, null, null, null]);
    expect((await connect(slug, deleted)).status).toBe(401);
    expect((await connect(slug, deleted, ORIGIN, `/collaboration?workspaceSlug=${slug}`)).status).toBe(401);
    for (const socket of otherSockets) socket.close();
  });

  it("the first proof of an address closes the sockets of whoever registered it before", async () => {
    const { slug, kept, open } = await twoSessions();
    const { body } = await callJson<{ user: { email: string } }>("/api/auth/me", { token: kept });
    const script = await callJson<{ token: string }>("/api/users/api-tokens/", { token: kept, body: { label: "s" } });
    const sockets = [...(await open(kept)), ...(await open(script.body.token))];
    await call("/api/auth/magic-link", { body: { email: body.user.email } });
    const token = await capturedMagicToken(body.user.email);
    const owner = await callJson<{ token: string }>("/api/auth/magic-link/verify", { body: { token } });

    const codes = (await Promise.all(sockets.map((socket) => socket.closed()))).map((closed) => closed?.code);
    expect(codes).toEqual([4003, 4003, 4003, 4003]);
    const [mine] = await open(owner.body.token);
    expect(await mine!.closed(50)).toBeNull();
    mine!.close();
    expect((await connect(slug, { token: kept })).status).toBe(401);
  });
});
