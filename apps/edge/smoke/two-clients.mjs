// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- waits for socket messages in order */

// Smoke test against a running `wrangler dev` (or a preview deploy):
// two separate clients sign up, share a workspace, connect over WebSocket and
// must see each other's presence within one second.
//
//   node smoke/two-clients.mjs [base-url]      (default http://localhost:8787)

const base = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const origin = new URL(base).origin;
const run = crypto.randomUUID().slice(0, 8);

const api = async (path, { token, body, method } = {}) => {
  const response = await fetch(`${base}${path}`, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      origin,
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(data)}`);
  return data;
};

const signup = (name) =>
  api("/api/auth/signup", {
    body: { email: `${name}-${run}@example.com`, password: "smoke-test-password", displayName: name },
  });

const open = (slug, token, clientId) =>
  new Promise((resolve, reject) => {
    const url = `${base.replace(/^http/, "ws")}/api/workspaces/${slug}/ws`;
    // Browsers send Origin and the session cookie automatically; Node's (undici) WebSocket takes them as options.
    const socket = new WebSocket(url, { headers: { origin, cookie: `qq_session=${token}` } });
    const messages = [];
    const waiters = [];
    socket.addEventListener("message", (event) => {
      messages.push(JSON.parse(event.data));
      waiters.splice(0).forEach((wake) => wake());
    });
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ type: "hello", clientId, lastSeq: 0 }));
      resolve({
        socket,
        next: async (predicate, timeoutMs = 1000) => {
          const deadline = Date.now() + timeoutMs;
          for (;;) {
            const index = messages.findIndex(predicate);
            if (index >= 0) return messages.splice(index, 1)[0];
            if (Date.now() >= deadline) throw new Error(`${clientId}: timed out waiting`);
            await new Promise((wake) => {
              waiters.push(wake);
              setTimeout(wake, deadline - Date.now());
            });
          }
        },
      });
    });
    socket.addEventListener("error", () => reject(new Error(`${clientId}: connection failed`)));
  });

const alice = await signup("alice");
const bob = await signup("bob");
const slug = `smoke-${run}`;
await api("/api/workspaces", { token: alice.token, body: { slug, name: "Smoke test" } });
await api(`/api/workspaces/${slug}/members`, { token: alice.token, body: { email: bob.user.email, role: 15 } });

const a = await open(slug, alice.token, `alice-${run}`);
await a.next((m) => m.type === "welcome");
const started = performance.now();
const b = await open(slug, bob.token, `bob-${run}`);
const welcome = await b.next((m) => m.type === "welcome");
const join = await a.next((m) => m.type === "presence" && m.event === "join");
const joinMs = Math.round(performance.now() - started);

const leaveStarted = performance.now();
b.socket.close();
await a.next((m) => m.type === "presence" && m.event === "leave");
const leaveMs = Math.round(performance.now() - leaveStarted);
a.socket.close();

console.log(
  JSON.stringify(
    {
      schemaVersion: welcome.schemaVersion,
      joinSeenBy: "alice",
      joinUser: join.userId === bob.user.id,
      joinMs,
      leaveMs,
    },
    null,
    2
  )
);
if (joinMs > 1000 || leaveMs > 1000) process.exit(1);
