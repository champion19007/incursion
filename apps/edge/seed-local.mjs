// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
/* oxlint-disable no-await-in-loop -- every change is sent and confirmed in order */

// Fills a running local app (pnpm --filter=edge dev:local) with a demo workspace to look around
// in. It signs in as three demo people and makes every change through the real sync
// connection, so the server checks each one exactly as it would for someone using the app.
//
//   pnpm --filter=edge seed:local [base-url]      (default http://127.0.0.1:8787)
//
// Demo accounts (password for all three: Demo-Password-2026):
//   alice@example.com  workspace admin, project admin
//   bob@example.com    member
//   carol@example.com  guest
// Running it again does nothing once the demo workspace exists. To start over, stop the app,
// delete apps/edge/.wrangler/state and run both commands again.

const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const origin = new URL(base).origin;
const PASSWORD = "Demo-Password-2026";
const SLUG = "demo";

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
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
};

const must = async (path, options) => {
  const result = await api(path, options);
  if (!result.ok) throw new Error(`${path}: ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
};

/** Signs up, or signs in when the account already exists. */
const account = async (name, email) => {
  const created = await api("/api/auth/signup", { body: { email, password: PASSWORD, displayName: name } });
  if (created.ok) return created.data;
  return must("/api/auth/login", { body: { email, password: PASSWORD } });
};

/** A sync connection that sends one change at a time and waits for the server's answer. */
const connect = (token, clientId) =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(`${base.replace(/^http/, "ws")}/api/workspaces/${SLUG}/ws`, {
      headers: { origin, cookie: `qq_session=${token}` },
    });
    const waiting = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if ((message.type === "ack" || message.type === "reject") && waiting.has(message.opId)) {
        waiting.get(message.opId)(message);
        waiting.delete(message.opId);
      }
    });
    socket.addEventListener("error", () => reject(new Error(`${clientId}: connection failed`)));
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ type: "hello", clientId, lastSeq: 0 }));
      const send = (type, entity, entityId, fields = {}) =>
        new Promise((done, fail) => {
          const op = { id: crypto.randomUUID(), clientId, type, entity, entityId, fields, ts: Date.now() };
          waiting.set(op.id, (message) => {
            if (message.type === "ack") done(message.ops);
            else
              fail(
                new Error(`${entity} ${type} refused: ${message.code}${message.field ? ` (${message.field})` : ""}`)
              );
          });
          socket.send(JSON.stringify({ type: "ops", ops: [op] }));
        });
      resolve({
        create: async (entity, fields, entityId = crypto.randomUUID()) => {
          const ops = await send("create", entity, entityId, fields);
          return { id: entityId, ops };
        },
        update: (entity, entityId, fields) => send("update", entity, entityId, fields),
        close: () => socket.close(),
      });
    });
  });

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- people and workspace

const alice = await account("Alice", "alice@example.com");
const bob = await account("Bob", "bob@example.com");
const carol = await account("Carol", "carol@example.com");

const workspace = await api("/api/workspaces", { token: alice.token, body: { slug: SLUG, name: "Demo Co" } });
if (!workspace.ok) {
  console.log(`The demo workspace already exists (${workspace.data.error ?? workspace.status}). Nothing to do.`);
  console.log(`Open ${origin}/${SLUG} and sign in as alice@example.com / ${PASSWORD}.`);
  process.exit(0);
}
await must(`/api/workspaces/${SLUG}/members`, { token: alice.token, body: { email: bob.user.email, role: 15 } });
await must(`/api/workspaces/${SLUG}/members`, { token: alice.token, body: { email: carol.user.email, role: 5 } });

const a = await connect(alice.token, "seed-alice-0001");
const b = await connect(bob.token, "seed-bob-00001");

// ---------------------------------------------------------------- the website project

const web = await a.create("project", {
  name: "Website relaunch",
  identifier: "WEB",
  description: "New site by spring.",
});
const states = Object.fromEntries(
  web.ops.filter((op) => op.entity === "state").map((op) => [op.fields.name, op.entityId])
);
await a.create("project_member", { project_id: web.id, user_id: bob.user.id, role: 15 });
await a.create("project_member", { project_id: web.id, user_id: carol.user.id, role: 5 });
const design = await a.create("label", { project_id: web.id, name: "Design", color: "#8b5cf6" });
const backend = await a.create("label", { project_id: web.id, name: "Backend", color: "#0ea5e9" });

const sprint0 = await a.create("cycle", {
  project_id: web.id,
  name: "Sprint 0",
  start_date: day(-21),
  end_date: day(1),
});
const sprint1 = await a.create("cycle", {
  project_id: web.id,
  name: "Sprint 1",
  start_date: day(-6),
  end_date: day(8),
});
await a.create("cycle", { project_id: web.id, name: "Sprint 2", start_date: day(9), end_date: day(22) });
const launch = await a.create("module", { project_id: web.id, name: "Launch checklist", status: "in-progress" });

// Agile settings: swimlanes, estimation roles, a choice property and a named priority.
await a.create("agile_config", {
  project_id: web.id,
  version: 0,
  lanes: [
    { id: "frontend", name: "Frontend" },
    { id: "backend", name: "Backend" },
  ],
  estimation_roles: [
    { id: "dev", name: "Development" },
    { id: "ux", name: "Design" },
  ],
  custom_fields: [{ id: "size", name: "T-shirt size", type: "select", options: ["S", "M", "L"] }],
  priorities: [{ id: "must", name: "Must have", level: "urgent" }],
});

const items = {};
const item = async (key, name, fields = {}, agile = {}) => {
  const created = await a.create("work_item", { project_id: web.id, name, ...fields });
  items[key] = created.id;
  if (Object.keys(agile).length > 0) await a.create("agile_item", { version: 0, ...agile }, created.id);
  return created.id;
};

await item("checkout", "Checkout redesign", { priority: "high" }, { kind: "epic" });
await item(
  "cart",
  "Cart page with saved items",
  { assignee_ids: [bob.user.id], label_ids: [design.id], state_id: states["In Progress"], cycle_id: sprint1.id },
  { kind: "story", lane: "frontend", role_points: { dev: "5", ux: "3" }, epic_ids: [items.checkout] }
);
await item(
  "payments",
  "Card payments",
  {
    assignee_ids: [alice.user.id],
    label_ids: [backend.id],
    state_id: states.Todo,
    cycle_id: sprint1.id,
    priority: "urgent",
  },
  {
    kind: "story",
    lane: "backend",
    role_points: { dev: "8", ux: null },
    priority: "must",
    blocked_note: "Waiting for the payment provider's test account",
    epic_ids: [items.checkout],
    attributes: { size: "L" },
  }
);
await item(
  "receipts",
  "Email receipts",
  { cycle_id: sprint1.id, state_id: states.Todo },
  { kind: "story", role_points: { dev: "2", ux: "1" } }
);
await item(
  "logo",
  "New logo",
  { state_id: states.Done, label_ids: [design.id], cycle_id: sprint0.id },
  { kind: "story", role_points: { dev: "1", ux: "5" } }
);
await item(
  "fonts",
  "Pick fonts",
  { state_id: states.Done, cycle_id: sprint0.id },
  { kind: "story", role_points: { ux: "2" } }
);
await item(
  "hosting",
  "Choose hosting",
  { state_id: states.Done, label_ids: [backend.id], cycle_id: sprint0.id },
  { kind: "issue", role_points: { dev: "3" } }
);
await item("search", "Site search", { priority: "medium", module_ids: [launch.id] }, { kind: "story" });
await item("seo", "Redirects from the old site", { priority: "low", module_ids: [launch.id], target_date: day(-2) });
await item("a11y", "Accessibility review", { module_ids: [launch.id], assignee_ids: [bob.user.id] });
await a.create("work_item", { project_id: web.id, name: "Write the card form", parent_id: items.payments });
// Sprint 0 is over: its end date moves into the past once its work is done.
await a.update("cycle", sprint0.id, { end_date: day(-8) });

await a.create("comment", { work_item_id: items.cart, body_html: "<p>Bob, can you share the latest mock-ups?</p>" });
await b.create("comment", {
  work_item_id: items.cart,
  body_html: "<p>Uploaded to the design folder this morning.</p>",
});
await b.create("vote", { work_item_id: items.search });
await a.create("vote", { work_item_id: items.search });
await a.create("view", {
  project_id: web.id,
  name: "Urgent work",
  rich_filters: { priority__in: "urgent" },
  display_filters: { layout: "list" },
});

// Time, goals, ideas, a risk board and the budget.
for (const [socket, workItem, offset, minutes, note] of [
  [a, items.payments, -2, 90, "Provider research"],
  [a, items.payments, -1, 45, "API keys"],
  [b, items.cart, -3, 120, "Layout"],
  [b, items.cart, -1, 60, "Saved items"],
  [b, items.a11y, 0, 30, "First pass"],
]) {
  await socket.create("time_entry", { work_item_id: workItem, spent_on: day(offset), duration_minutes: minutes, note });
}
const goal = await a.create("goal", {
  project_id: web.id,
  title: "Double online orders",
  description: "Make buying online quicker than calling us.",
  status: "active",
  target_date: day(90),
  work_item_ids: [items.checkout, items.payments],
});
await a.create("goal_metric", {
  goal_id: goal.id,
  name: "Orders a week",
  unit: "orders",
  start_value: "40",
  target_value: "80",
  current_value: "52",
});
await b.create("idea", {
  project_id: web.id,
  title: "Guest checkout",
  description: "No account needed to buy.",
  goal_id: goal.id,
});
await b.create("idea", { project_id: web.id, title: "Gift cards", status: "exploring" });
const risks = await a.create("board", { project_id: web.id, name: "Launch risks", template: "risk" });
await a.create("board_card", {
  board_id: risks.id,
  title: "Payment provider approval is late",
  properties: { status: "Identified", likelihood: "Medium", impact: "High", owner: "Alice" },
});
await a.create("board_card", {
  board_id: risks.id,
  title: "Old links break",
  properties: { status: "Mitigating", likelihood: "High", impact: "Medium" },
});
await a.create("budget", { project_id: web.id, currency: "EUR", planned_amount: "25000" });
await a.create("cost_rate", {
  project_id: web.id,
  user_id: alice.user.id,
  hourly_rate: "85",
  effective_from: day(-60),
});
await a.create("cost_rate", { project_id: web.id, user_id: bob.user.id, hourly_rate: "70", effective_from: day(-60) });
await a.create("expense", {
  project_id: web.id,
  spent_on: day(-10),
  amount: "1200",
  category: "Design",
  description: "Stock photos",
});
// Today's burndown point.
await a.create("agile_snapshot", { project_id: web.id, captured_at: 1 }, `${web.id}_${day(0).replaceAll("-", "")}`);

// ---------------------------------------------------------------- a second, smaller project

const mobile = await a.create("project", { name: "Mobile app", identifier: "MOB" });
await a.create("project_member", { project_id: mobile.id, user_id: bob.user.id, role: 15 });
for (const name of ["Sign-in screen", "Push notifications", "Offline mode"]) {
  await a.create("work_item", { project_id: mobile.id, name, assignee_ids: [bob.user.id] });
}

a.close();
b.close();
console.log(`Demo workspace ready: ${origin}/${SLUG}`);
console.log(`Sign in as alice@example.com, bob@example.com or carol@example.com, password ${PASSWORD}.`);
