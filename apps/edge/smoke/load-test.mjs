// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Load test for one workspace: how many people can work in it at once before changes slow down.
// One workspace is one Durable Object (one thread), so this is the number that limits a team.
//
//   pnpm --filter=edge dev:local --no-build        in one terminal
//   node apps/edge/smoke/load-test.mjs              in another (local only)
//
// Options: --base http://127.0.0.1:8787  --stages 10,25,50,100  --seconds 20  --rate 1
//          --doc-users 10  (people typing in one doc at once; 0 skips the doc test)
//
// Each stage connects that many people, each changing a work item `rate` times a second, and
// reports how long the server takes to confirm a change (p50/p95/p99), throughput and refusals.
// The doc test has people typing into one doc over the live socket. It makes throwaway accounts
// and a throwaway workspace each run; it sends a made-up client IP per account so the local
// sign-up limits do not get in the way. Never point it at a real deployment.

/* oxlint-disable no-await-in-loop -- stages and paced changes run one after another on purpose */
import * as Y from "yjs";

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const base = arg("base", "http://127.0.0.1:8787").replace(/\/$/, "");
const origin = new URL(base).origin;
const stages = arg("stages", "10,25,50,100").split(",").map(Number);
const seconds = Number(arg("seconds", "20"));
const rate = Number(arg("rate", "1"));
const docUsers = Number(arg("doc-users", "10"));
const run = Date.now().toString(36);
const password = `load-${crypto.randomUUID()}`;
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(base)) throw new Error("local servers only");

const api = async (path, { token, body, method, ip } = {}) => {
  const response = await fetch(`${base}${path}`, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      origin,
      ...(ip ? { "cf-connecting-ip": ip } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(data)}`);
  return data;
};

const signup = (n) =>
  api("/api/auth/signup", {
    ip: `10.${(n >> 8) & 255}.${n & 255}.7`,
    body: { email: `load-${run}-${n}@example.test`, password, displayName: `Load ${n}` },
  });

/** A sync connection; `send` resolves with the confirmation time in ms, or rejects with the refusal. */
const connect = (slug, token, clientId) =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(`${base.replace(/^http/, "ws")}/api/workspaces/${slug}/ws`, {
      headers: { origin, authorization: `Bearer ${token}` },
    });
    const waiting = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      const wait = waiting.get(message.opId);
      if (wait && (message.type === "ack" || message.type === "reject")) {
        waiting.delete(message.opId);
        wait(message);
      }
    });
    socket.addEventListener("error", () => reject(new Error(`${clientId}: connection failed`)));
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ type: "hello", clientId, lastSeq: 0 }));
      const send = (type, entity, entityId, fields) =>
        new Promise((done, fail) => {
          const op = { id: crypto.randomUUID(), clientId, type, entity, entityId, fields, ts: Date.now() };
          const started = performance.now();
          waiting.set(op.id, (message) => {
            if (message.type === "ack") done(performance.now() - started);
            else fail(new Error(message.code));
          });
          socket.send(JSON.stringify({ type: "ops", ops: [op] }));
        });
      resolve({ send, close: () => socket.close() });
    });
  });

const percentile = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;
const ms = (value) => `${value.toFixed(0)} ms`;
const inBatches = async (items, size, work) => {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(work))));
  return out;
};

// ---------------------------------------------------------------- setup

const maxUsers = Math.max(...stages, docUsers);
console.log(`Creating ${maxUsers + 1} throwaway accounts (password hashing makes this slow)...`);
const admin = await signup(0);
const users = await inBatches(
  Array.from({ length: maxUsers }, (_, i) => i + 1),
  8,
  signup
);
const slug = `load-${run}`;
await api("/api/workspaces", { token: admin.token, body: { slug, name: `Load ${run}` } });
await inBatches(users, 10, (u) =>
  api(`/api/workspaces/${slug}/members`, { token: admin.token, body: { email: u.user.email, role: 15 } })
);
const adminSocket = await connect(slug, admin.token, `load-admin-${run}`);
const projectId = crypto.randomUUID();
await adminSocket.send("create", "project", projectId, { name: "Load", identifier: "LOAD" });
await inBatches(users, 10, (u) =>
  adminSocket.send("create", "project_member", crypto.randomUUID(), {
    project_id: projectId,
    user_id: u.user.id,
    role: 15,
  })
);

// ---------------------------------------------------------------- sync stages

const results = [];
for (const count of stages) {
  const people = await inBatches(users.slice(0, count), 20, async (u, i) => {
    const socket = await connect(slug, u.token, `load-${run}-${count}-${i}`);
    const itemId = crypto.randomUUID();
    await socket.send("create", "work_item", itemId, { project_id: projectId, name: `Item ${i}` });
    return { socket, itemId };
  });
  const latencies = [];
  let refused = 0;
  console.log(`  ${count} people connected, measuring...`);
  const until = Date.now() + seconds * 1000;
  await Promise.all(
    people.map(async ({ socket, itemId }, i) => {
      // Spread the first changes so the people do not all start in the same millisecond.
      await new Promise((r) => setTimeout(r, (i * 1000) / rate / people.length));
      let n = 0;
      while (Date.now() < until) {
        const next = Date.now() + 1000 / rate;
        try {
          latencies.push(await socket.send("update", "work_item", itemId, { name: `Item ${i} edit ${n++}` }));
        } catch {
          refused++;
        }
        await new Promise((r) => setTimeout(r, Math.max(0, next - Date.now())));
      }
    })
  );
  people.forEach(({ socket }) => socket.close());
  const snapshotStarted = performance.now();
  await api(`/api/workspaces/${slug}/snapshot`, { token: users[0].token });
  const snapshotMs = performance.now() - snapshotStarted;
  latencies.sort((a, b) => a - b);
  results.push({
    people: count,
    changes: latencies.length,
    "per second": (latencies.length / seconds).toFixed(1),
    p50: ms(percentile(latencies, 0.5)),
    p95: ms(percentile(latencies, 0.95)),
    p99: ms(percentile(latencies, 0.99)),
    refused,
    "snapshot after": ms(snapshotMs),
  });
  console.log(`  ${count} people done`);
}
console.log(`\nSync: each person changes a work item ${rate}x a second for ${seconds} s`);
console.table(results);

// ---------------------------------------------------------------- live doc

if (docUsers > 0) {
  const pageId = crypto.randomUUID();
  await adminSocket.send("create", "page", pageId, { project_id: projectId, name: "Load doc" });
  const writers = await Promise.all(
    users.slice(0, docUsers).map(
      (u) =>
        new Promise((resolve, reject) => {
          const socket = new WebSocket(`${base.replace(/^http/, "ws")}/collaboration?workspaceSlug=${slug}`, {
            headers: { origin, authorization: `Bearer ${u.token}` },
          });
          socket.binaryType = "arraybuffer";
          const doc = new Y.Doc();
          const pending = [];
          socket.addEventListener("message", (event) => {
            const bytes = new Uint8Array(event.data);
            // [name][type]...: type 8 is "saved" (sync status). Names here are 36-char ids.
            if (bytes[37] === 8) pending.shift()?.();
          });
          socket.addEventListener("error", () => reject(new Error("doc socket failed")));
          socket.addEventListener("open", () => {
            const name = new TextEncoder().encode(pageId);
            const msg = (...parts) => {
              const out = [name.length, ...name];
              for (const part of parts) out.push(...(typeof part === "number" ? [part] : varBytes(part)));
              return Uint8Array.from(out);
            };
            socket.send(msg(2, 0, new TextEncoder().encode("{}")));
            resolve({
              type: (text) =>
                new Promise((done) => {
                  const before = Y.encodeStateVector(doc);
                  doc.getText("t").insert(doc.getText("t").length, text);
                  const started = performance.now();
                  pending.push(() => done(performance.now() - started));
                  socket.send(msg(0, 2, Y.encodeStateAsUpdate(doc, before)));
                }),
              close: () => socket.close(),
            });
          });
        })
    )
  );
  const latencies = [];
  const until = Date.now() + seconds * 1000;
  await Promise.all(
    writers.map(async (w, i) => {
      await new Promise((r) => setTimeout(r, i * 20));
      while (Date.now() < until) {
        latencies.push(await w.type("a"));
        await new Promise((r) => setTimeout(r, 150)); // about 6 keystrokes a second each
      }
    })
  );
  writers.forEach((w) => w.close());
  latencies.sort((a, b) => a - b);
  console.log(`\nLive doc: ${docUsers} people typing in one doc (about 6 keys a second each) for ${seconds} s`);
  console.table([
    {
      keystrokes: latencies.length,
      "per second": (latencies.length / seconds).toFixed(1),
      p50: ms(percentile(latencies, 0.5)),
      p95: ms(percentile(latencies, 0.95)),
      p99: ms(percentile(latencies, 0.99)),
    },
  ]);
}
adminSocket.close();

/** lib0 varUint length prefix, then the bytes. */
function varBytes(bytes) {
  const out = [];
  let n = bytes.length;
  while (n > 0x7f) {
    out.push(0x80 | (n & 0x7f));
    n = Math.floor(n / 128);
  }
  out.push(n);
  return [...out, ...bytes];
}
