// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Browser smoke test of the web app on the edge backend: two people sign up, share a workspace
// and a project, and see each other's changes live, including one made offline.
//
// Needs Playwright with Chromium (not a repository dependency). Build and serve first:
//   VITE_BACKEND=edge VITE_API_BASE_URL= pnpm --filter=web build
//   (cd apps/edge && wrangler dev --env preview --var APP_ORIGIN:http://127.0.0.1:8787 --ip 127.0.0.1)
//   node apps/edge/smoke/web-ui.mjs [base-url]
// Each run signs up two accounts; the sign-up limit is 10 an hour per address.

import { createRequire } from "node:module";

const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const run = Date.now().toString(36);
const password = "Correct-Horse-Battery-9";

let chromium;
try {
  // require() also finds a global install (NODE_PATH); import() does not.
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  console.error("Playwright is not installed: npm install -g playwright && npx playwright install chromium");
  process.exit(2);
}

let alice;
let bob;
const failures = [];
/** What went wrong in the browsers since the step began: failed requests, and errors in the console. */
let problems = [];
const watch = (name, page) => {
  const note = (text) => problems.push(`${name}: ${text.slice(0, 300)}`);
  page.on("response", (response) => {
    if (response.status() >= 400) note(`${response.status()} ${response.request().method()} ${response.url()}`);
  });
  page.on("requestfailed", (request) => note(`${request.failure()?.errorText} ${request.url()}`));
  page.on("pageerror", (error) => note(error.message));
  page.on("console", (message) => message.type() === "error" && note(message.text()));
};
/** What a person would see on the page, on one line. */
const seen = async ({ page }) => {
  const text = await page.innerText("body", { timeout: 5_000 }).catch((error) => error.message);
  return `${page.url()} ${text.replace(/\s+/g, " ").slice(0, 700)}`;
};

const check = async (name, fn) => {
  problems = [];
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures.push(name);
    // The first lines say which wait ran out.
    console.log(`FAIL  ${name}: ${String(error.message).split("\n").slice(0, 4).join(" ")}`);
    if (alice) console.log(`      alice sees: ${await seen(alice)}`);
    if (bob) console.log(`      bob sees: ${await seen(bob)}`);
    for (const problem of new Set(problems.slice(0, 15))) console.log(`      ${problem}`);
  }
};

const browser = await chromium.launch();

const signUp = async (name) => {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  watch(name, page);
  const email = `${name}-${run}@example.com`;
  await page.goto(`${base}/sign-up`);
  await page.fill("input[name=email]", email);
  await page.keyboard.press("Enter");
  await page.fill("input[name=password]", password);
  await page.fill("input[name=confirm_password]", password);
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-up"), { timeout: 15_000 });
  return { page, email };
};

const slug = `smoke-${run}`;

/** Opens a page and waits for the server's welcome: a page shows its buttons before it gets live changes. */
const openLive = async (page, url) => {
  const connected = async () => {
    const socket = await page.waitForEvent("websocket", (ws) => ws.url().endsWith(`/${slug}/ws`));
    await socket.waitForEvent("framereceived", ({ payload }) => String(payload).includes('"type":"welcome"'));
  };
  await Promise.all([connected(), page.goto(url)]);
};

let projectUrl = "";

await check("a new browser can reach the sign-in form", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const signInForm = () => page.waitForSelector("input[type=password]", { timeout: 15_000 });
  await page.goto(`${base}/sign-up`);
  await page.click("a:has-text('Sign in')");
  await signInForm();
  await page.click("a:has-text('Forgot your password')");
  await page.waitForURL((url) => url.pathname.includes("forgot-password"), { timeout: 15_000 });
  await page.click("a[href^='/sign-in']");
  await signInForm();
  await context.close();
});

await check("two people sign up", async () => {
  alice = await signUp("alice");
  bob = await signUp("bob");
});

await check("alice creates a workspace and adds bob", async () => {
  const a = alice.page;
  await a.goto(`${base}/create-workspace`);
  await a.fill("#workspaceName", "Smoke");
  await a.fill("#workspaceUrl", slug);
  // "How many people" starts on "Just myself".
  await a.click("button:has-text('Create workspace')");
  await a.waitForURL((url) => url.pathname.includes(slug), { timeout: 20_000 });
  const added = await a.request.post(`${base}/api/workspaces/${slug}/members`, {
    headers: { origin: base },
    data: { email: bob.email, role: 15 },
  });
  if (!added.ok()) throw new Error(`adding bob: ${added.status()}`);
});

await check("alice creates a project", async () => {
  const a = alice.page;
  await a.goto(`${base}/${slug}/projects/`);
  await a.click("button:has-text('Add Project')");
  await a.fill("#name", "Launch");
  await a.fill("#identifier", "LCH");
  await a.click("button:has-text('Create project')");
  await a.getByText("Open project", { exact: true }).click();
  await a.waitForURL((url) => url.pathname.includes("/issues"), { timeout: 15_000 });
  projectUrl = a.url();
});

await check("alice adds bob to the project", async () => {
  const a = alice.page;
  const projectId = projectUrl.split("/projects/")[1].split("/")[0];
  await a.goto(`${base}/${slug}/settings/projects/${projectId}/members`);
  await a.click("button:has-text('Add member')");
  await a.getByText("Select co-worker").first().click();
  await a.getByText(/bob-/).first().click();
  await a
    .getByRole("button", { name: /Add member/ })
    .last()
    .click();
  await a.getByText(bob.email).waitFor({ timeout: 10_000 });
});

await check("bob sees alice's new work item live", async () => {
  await openLive(bob.page, projectUrl);
  // The top bar's "New work item" (the page headers no longer have their own Add button on desktop).
  await bob.page.getByText("New work item", { exact: true }).first().waitFor({ timeout: 20_000 });
  await openLive(alice.page, projectUrl);
  await alice.page.getByText("New work item", { exact: true }).first().click();
  await alice.page.fill("input[name=name], textarea[name=name]", "Book the venue");
  const started = Date.now();
  await alice.page.click("button[type=submit]:has-text('Create work item')");
  await bob.page.getByText("Book the venue").first().waitFor({ timeout: 5_000 });
  console.log(`      after ${Date.now() - started} ms`);
});

await check("alice sees bob's priority change live", async () => {
  await bob.page.getByText("Book the venue").first().click();
  await bob.page.getByText("None", { exact: true }).last().click();
  await bob.page.getByText("Urgent", { exact: true }).last().click();
  await alice.page.getByText("Book the venue").first().click();
  await alice.page.getByText("Urgent", { exact: true }).first().waitFor({ timeout: 5_000 });
});

await check("a comment bob writes offline reaches alice after he reconnects", async () => {
  await bob.page.context().setOffline(true);
  await bob.page.locator(".ProseMirror").last().click();
  await bob.page.keyboard.type("Written while offline");
  await bob.page.getByRole("button", { name: "Comment", exact: true }).click();
  await bob.page.waitForTimeout(1_000);
  await bob.page.context().setOffline(false);
  await alice.page.getByText("Written while offline").first().waitFor({ timeout: 15_000 });
});

await check("everything is still there after a reload", async () => {
  await alice.page.reload();
  await alice.page.getByText("Book the venue").first().waitFor({ timeout: 15_000 });
});

await check("a description alice edits while bob edits it offline keeps both texts", async () => {
  const open = async ({ page }) => {
    await openLive(page, projectUrl);
    await page.getByText("Book the venue").first().click();
    await page.locator(".ProseMirror").first().click({ timeout: 15_000 });
  };
  await open(alice);
  await open(bob);
  await bob.page.context().setOffline(true);
  await bob.page.keyboard.type("Bob wrote this offline");
  await alice.page.keyboard.type("Alice wrote this online");
  // Both save by themselves, 1.5 seconds after the last key.
  await alice.page.waitForTimeout(4_000);
  await bob.page.context().setOffline(false);
  await Promise.all(
    [alice, bob].flatMap(({ page }) =>
      ["Bob wrote this offline", "Alice wrote this online"].map((text) =>
        page.locator(".ProseMirror").first().getByText(text).first().waitFor({ timeout: 40_000 })
      )
    )
  );
});

await check("a work item goes into a section, and a deleted section leaves bob's screen", async () => {
  const a = alice.page;
  const b = bob.page;
  const projectId = projectUrl.split("/projects/")[1].split("/")[0];
  const sections = `${base}/${slug}/settings/projects/${projectId}/sections`;
  await a.goto(sections);
  await a.getByRole("button", { name: "Add section" }).click();
  await a.getByPlaceholder("Section name").fill("Build phase");
  await a.getByPlaceholder("Section name").press("Enter");
  await a.getByRole("heading", { name: "Build phase" }).waitFor({ timeout: 10_000 });
  await a.goto(projectUrl);
  await a.getByText("Book the venue").first().click();
  await a.getByRole("button", { name: "No section" }).click();
  await a.getByRole("option", { name: "Build phase" }).click();
  await a.getByRole("button", { name: "Build phase" }).waitFor({ timeout: 10_000 });

  await openLive(b, projectUrl);
  await b.getByRole("button", { name: "Display" }).click();
  await b.getByRole("button", { name: "Section", exact: true }).first().click();
  await b.keyboard.press("Escape");
  await b.getByText("Build phase").first().waitFor({ timeout: 10_000 });

  await a.goto(sections);
  await a.getByRole("heading", { name: "Build phase" }).hover();
  await a.getByRole("button", { name: "Delete Build phase" }).click();
  await a.getByRole("button", { name: "Delete", exact: true }).click();
  await b.getByText("Build phase").first().waitFor({ state: "detached", timeout: 10_000 });
  await b.getByText("Book the venue").first().waitFor({ timeout: 10_000 });
});

await check("a state alice deletes leaves bob's screen", async () => {
  const projectId = projectUrl.split("/projects/")[1].split("/")[0];
  const states = `${base}/${slug}/settings/projects/${projectId}/states`;
  const a = alice.page;
  const onBobs = bob.page.getByText("On hold", { exact: true }).first();
  await openLive(bob.page, states);
  await openLive(a, states);
  await a.getByRole("button", { name: "Add a state to started" }).click();
  await a.getByPlaceholder("Name", { exact: true }).fill("On hold");
  await a.getByRole("button", { name: "Create", exact: true }).click();
  await onBobs.waitFor({ timeout: 10_000 });
  await a.getByText("On hold", { exact: true }).first().hover();
  await a.getByRole("button", { name: "Delete On hold" }).click();
  await a.getByRole("button", { name: "Delete", exact: true }).click();
  await onBobs.waitFor({ state: "detached", timeout: 10_000 });
});

await check("alice's new goal shows live for bob; bob's idea becomes a work item in that goal", async () => {
  const planning = `${projectUrl.split("/issues")[0]}/planning`;
  await openLive(bob.page, planning);
  // The header's button; an empty page also offers one in its empty state.
  await bob.page.getByRole("button", { name: "New goal" }).first().waitFor({ timeout: 15_000 });
  await openLive(alice.page, planning);
  await alice.page.getByRole("button", { name: "New goal" }).first().click();
  await alice.page.getByRole("dialog").getByLabel("Title").fill("Launch publicly");
  await alice.page.getByRole("button", { name: "Save goal" }).click();
  await bob.page.getByText("Launch publicly").first().waitFor({ timeout: 10_000 });

  await bob.page.getByRole("button", { name: "Ideas", exact: true }).click();
  await bob.page.getByRole("button", { name: "New idea" }).click();
  await bob.page.getByRole("dialog").getByLabel("Title").fill("Referral scheme");
  await bob.page.getByRole("button", { name: "No goal" }).click();
  await bob.page.getByRole("option", { name: "Launch publicly" }).click();
  await bob.page.getByRole("button", { name: "Save idea" }).click();
  await bob.page.getByRole("button", { name: "Create work item" }).click();
  await bob.page.getByText("Work item LCH-2 created").waitFor({ timeout: 10_000 });
  // The server added the new work item to Alice's goal, which Bob may not edit himself.
  await alice.page.getByText("Referral scheme").first().waitFor({ timeout: 10_000 });
});

await check("alice sets a budget, records an expense, and the report shows what is left", async () => {
  const a = alice.page;
  await a.goto(`${projectUrl.split("/issues")[0]}/costs`);
  await a.getByRole("button", { name: "Set budget" }).first().click();
  await a.getByPlaceholder("25000").fill("1000");
  await a.getByRole("button", { name: "Choose a currency" }).click();
  // The open list's own search box, not the one in the top bar.
  await a.getByPlaceholder("Search", { exact: true }).last().fill("EUR");
  await a.getByRole("option", { name: /^EUR/ }).click();
  await a.getByRole("button", { name: "Save budget" }).click();
  await a.getByText("Budget saved.").waitFor({ timeout: 10_000 });
  // The header's button; an empty page also offers one in its empty state.
  await a.getByRole("button", { name: "New expense" }).first().click();
  await a.locator("input[name=description]").fill("Venue deposit");
  await a.locator("input[name=amount]").fill("250");
  await a.getByRole("button", { name: "Save expense" }).click();
  await a.getByText("Expense saved.").waitFor({ timeout: 10_000 });
  // 1,000 budget less the 250 expense.
  await a.getByText("€750.00").first().waitFor({ timeout: 10_000 });
});

await check("the portfolio adds up alice's project", async () => {
  await alice.page.goto(`${base}/${slug}/portfolio`);
  await alice.page.getByRole("link", { name: /^Launch\s*LCH$/ }).waitFor({ timeout: 10_000 });
});

await check("alice adds stories in the agile backlog; bob sees them live", async () => {
  const agile = `${projectUrl.split("/issues")[0]}/agile`;
  await openLive(bob.page, agile);
  await bob.page.getByText("Book the venue").first().waitFor({ timeout: 15_000 });
  await openLive(alice.page, agile);
  // The agile workbench has its own "New work item" (so does the top bar).
  await alice.page
    .getByRole("region", { name: "Agile planning" })
    .getByRole("button", { name: "New work item" })
    .click();
  await alice.page.locator("textarea[name=names]").fill("Hire a photographer\nBook a caterer");
  await alice.page.getByRole("button", { name: "Create work items" }).click();
  await alice.page.getByText("2 work items created.").waitFor({ timeout: 10_000 });
  await bob.page.getByText("Book a caterer").first().waitFor({ timeout: 10_000 });
});

await check("alice records today's progress in the agile reports", async () => {
  // Agile planning > Reports is the Reports page fixed to this project; Burndown holds the button.
  const empty = "Record today's progress to begin tracking.";
  await alice.page.goto(`${projectUrl.split("/issues")[0]}/agile?view=reports`);
  await alice.page.getByText(empty).waitFor({ timeout: 15_000 });
  await alice.page.getByRole("button", { name: "Record today's progress" }).click();
  await alice.page.getByText(empty).waitFor({ state: "detached", timeout: 10_000 });
});

await check("an empty doc stays open when its connection drops, and connects again by itself", async () => {
  const page = await alice.page.context().newPage();
  const sockets = new Set();
  let cut = false;
  await page.routeWebSocket(/\/collaboration/, (socket) => {
    if (cut) return void socket.close({ code: 1012 });
    socket.connectToServer();
    sockets.add(socket);
  });
  await page.goto(`${base}/${slug}/docs`);
  await page.getByText("Blank doc", { exact: true }).click();
  await page.waitForURL(/\/pages\//, { timeout: 15_000 });
  const lost = page.getByText("Connection lost");
  await page.getByText("Syncing...").waitFor({ timeout: 15_000 });
  await page.getByText("Syncing...").waitFor({ state: "detached", timeout: 15_000 });
  cut = true;
  await Promise.all([...sockets].map((socket) => socket.close({ code: 1012 })));
  await lost.waitFor({ timeout: 30_000 });
  await page.locator(".ProseMirror").last().click({ timeout: 5_000 });
  await page.keyboard.type("Typed while cut off");
  cut = false;
  // It tries again at least every 30 seconds.
  await lost.waitFor({ state: "detached", timeout: 40_000 });
  await page.getByText("Typed while cut off").waitFor({ timeout: 5_000 });
  await page.close();
});

await check("alice gives bob a view-only role", async () => {
  const a = alice.page;
  await a.goto(`${projectUrl.split("/issues")[0]}/agile`);
  await a.getByRole("link", { name: "Agile settings" }).click();
  // Enter adds it: "Add role" is also a button under estimation roles.
  await a.getByPlaceholder("New role name").fill("Viewers");
  await a.getByPlaceholder("New role name").press("Enter");
  await a.getByText("Viewers").first().click();
  await a.getByRole("checkbox", { name: /bob/ }).check();
  await a.getByRole("button", { name: "Save changes" }).click();
  // After a reload, the saved role has Bob in it.
  await a.waitForTimeout(1_500);
  await a.reload();
  await a.getByRole("link", { name: "Agile settings" }).click();
  await a.getByText("Viewers").first().waitFor({ timeout: 10_000 });
  await a
    .getByText(/1 member/)
    .first()
    .waitFor({ timeout: 10_000 });
});

await check("two swimlanes cannot share a name", async () => {
  const a = alice.page;
  const add = async (name) => {
    await a.getByPlaceholder("For example, Frontend").fill(name);
    await a.getByPlaceholder("For example, Frontend").press("Enter");
  };
  await add("Design");
  await add("design");
  await a.getByRole("button", { name: "Save changes" }).click();
  await a.getByText("Two swimlanes have the same name.").first().waitFor({ timeout: 10_000 });
});

await check("bob's next work item is refused by his role", async () => {
  await bob.page.goto(projectUrl);
  await bob.page.getByText("New work item", { exact: true }).first().click();
  await bob.page.fill("input[name=name], textarea[name=name]", "Not allowed");
  await bob.page.click("button[type=submit]:has-text('Create work item')");
  await bob.page.getByText("Your project role does not permit create work.").first().waitFor({ timeout: 10_000 });
});

if (process.env.SMOKE_SHOTS) {
  await alice.page.screenshot({ path: `${process.env.SMOKE_SHOTS}/alice.png` });
  await bob.page.screenshot({ path: `${process.env.SMOKE_SHOTS}/bob.png` });
}
await browser.close();
console.log(failures.length === 0 ? "\nall passed" : `\n${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
