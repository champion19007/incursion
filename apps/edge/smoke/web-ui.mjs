// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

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

const failures = [];
const check = async (name, fn) => {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL  ${name}: ${String(error.message).split("\n")[0]}`);
  }
};

const browser = await chromium.launch();

const signUp = async (name) => {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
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
let alice;
let bob;
let projectUrl = "";

await check("two people sign up", async () => {
  alice = await signUp("alice");
  bob = await signUp("bob");
});

await check("alice creates a workspace and adds bob", async () => {
  const a = alice.page;
  await a.goto(`${base}/create-workspace`);
  await a.fill("#workspaceName", "Smoke");
  await a.fill("#workspaceUrl", slug);
  await a.click("text=Select a range");
  await a.click("text=Just myself");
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
  await a.fill("input[name=name]", "Launch");
  await a.fill("input[name=identifier]", "LCH");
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
  await bob.page.goto(projectUrl);
  // The top bar's "New work item" (the page headers no longer have their own Add button on desktop).
  await bob.page.getByText("New work item", { exact: true }).first().waitFor({ timeout: 20_000 });
  await alice.page.goto(projectUrl);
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

await check("bob logs time; alice, the project admin, sees it live in the project timesheet", async () => {
  const projectBase = projectUrl.split("/issues")[0];
  await alice.page.goto(`${projectBase}/timesheets`);
  await alice.page.getByLabel("Show").selectOption("project");
  await bob.page.goto(`${base}/${slug}/browse/LCH-1/`);
  await bob.page.getByRole("button", { name: "Log time" }).click();
  await bob.page.getByLabel("Duration in minutes").fill("45");
  await bob.page.getByRole("button", { name: "Save time" }).click();
  await bob.page.getByText("45m logged by you this week.").waitFor({ timeout: 10_000 });
  await alice.page.getByRole("cell", { name: "45m" }).waitFor({ timeout: 10_000 });
  // Only the person who logged time changes it.
  await alice.page.getByText("View only").first().waitFor({ timeout: 5_000 });
});

await check("alice's new goal shows live for bob; bob's idea becomes a work item in that goal", async () => {
  const planning = `${projectUrl.split("/issues")[0]}/planning`;
  await bob.page.goto(planning);
  // The header's button; an empty page also offers one in its empty state.
  await bob.page.getByRole("button", { name: "New goal" }).first().waitFor({ timeout: 15_000 });
  await alice.page.goto(planning);
  await alice.page.getByRole("button", { name: "New goal" }).first().click();
  await alice.page.getByLabel("Goal title").fill("Launch publicly");
  await alice.page.getByRole("button", { name: "Save goal" }).click();
  await bob.page.getByText("Launch publicly").first().waitFor({ timeout: 10_000 });

  await bob.page.getByRole("button", { name: "Idea board" }).click();
  await bob.page.getByRole("button", { name: "New idea" }).click();
  await bob.page.getByLabel("Idea title").fill("Referral scheme");
  await bob.page.getByLabel("Linked goal").selectOption({ label: "Launch publicly" });
  await bob.page.getByRole("button", { name: "Save idea" }).click();
  await bob.page.getByRole("button", { name: "Create work item" }).click();
  await bob.page.getByText("Work item LCH-2 created").waitFor({ timeout: 10_000 });
  // The server added the new work item to Alice's goal, which Bob may not edit himself.
  await alice.page.getByText("Referral scheme").first().waitFor({ timeout: 10_000 });
});

await check("alice makes a board; bob adds a card live and turns it into a work item", async () => {
  const boards = `${projectUrl.split("/issues")[0]}/boards`;
  await alice.page.goto(boards);
  await alice.page.getByRole("button", { name: "New board" }).click();
  await alice.page.getByLabel("Board name").fill("Launch tasks");
  await alice.page.getByRole("button", { name: "Create board" }).click();
  await alice.page.waitForURL((url) => /\/boards\/[^/]+$/.test(url.pathname), { timeout: 10_000 });
  await bob.page.goto(alice.page.url());
  await bob.page.getByRole("button", { name: "New card" }).click();
  await bob.page.getByLabel("Card title").fill("Order badges");
  await bob.page.getByRole("button", { name: "Save card" }).click();
  await alice.page.getByText("Order badges").first().waitFor({ timeout: 10_000 });
  await bob.page.getByRole("button", { name: "Create work item" }).click();
  await bob.page.getByRole("link", { name: /LCH-3/ }).waitFor({ timeout: 10_000 });
});

await check("alice sets a budget and bob's rate; the report prices bob's logged time", async () => {
  const a = alice.page;
  await a.goto(`${projectUrl.split("/issues")[0]}/costs`);
  await a.getByRole("button", { name: "Set budget" }).first().click();
  await a.locator("input[name=currency]").fill("EUR");
  await a.locator("input[name=planned_amount]").fill("1000");
  await a.getByRole("button", { name: "Save budget" }).click();
  await a.getByRole("button", { name: "Hourly rates" }).click();
  await a.getByRole("button", { name: "Add hourly rate" }).click();
  const bobOption = await a.locator("select[name=member_id] option", { hasText: /bob/ }).getAttribute("value");
  await a.locator("select[name=member_id]").selectOption(bobOption);
  await a.locator("input[name=hourly_rate]").fill("60");
  await a.locator("input[name=effective_from]").fill("2026-01-01");
  await a.getByRole("button", { name: "Add rate" }).click();
  await a.getByRole("button", { name: "Cost report" }).click();
  // Bob logged 45 minutes earlier: 45.00 at 60 an hour.
  await a
    .getByText(/45\.00/)
    .first()
    .waitFor({ timeout: 10_000 });
});

await check("the portfolio adds up alice's project", async () => {
  await alice.page.goto(`${base}/${slug}/portfolio`);
  await alice.page.getByRole("link", { name: "Launch", exact: true }).first().waitFor({ timeout: 10_000 });
  await alice.page.getByText("LCH", { exact: true }).first().waitFor({ timeout: 5_000 });
});

await check("alice adds stories in the agile backlog; bob sees them live", async () => {
  const agile = `${projectUrl.split("/issues")[0]}/agile`;
  await bob.page.goto(agile);
  await bob.page.getByText("Book the venue").first().waitFor({ timeout: 15_000 });
  await alice.page.goto(agile);
  // The agile header has its own "New work item" (the sidebar has Plane's).
  await alice.page.getByRole("button", { name: "New work item" }).last().click();
  await alice.page.locator("textarea[name=names]").fill("Hire a photographer\nBook a caterer");
  await alice.page.getByRole("button", { name: "Create work items" }).click();
  await alice.page.getByText("2 work items created.").waitFor({ timeout: 10_000 });
  await bob.page.getByText("Book a caterer").first().waitFor({ timeout: 10_000 });
});

await check("alice records today's progress in the agile reports", async () => {
  await alice.page.goto(`${projectUrl.split("/issues")[0]}/agile?view=reports`);
  await alice.page.getByText("No observations recorded yet").waitFor({ timeout: 15_000 });
  await alice.page.getByRole("button", { name: "Record today's progress" }).click();
  await alice.page.getByText("No observations recorded yet").waitFor({ state: "detached", timeout: 10_000 });
});

await check("alice gives bob a view-only role", async () => {
  const a = alice.page;
  await a.goto(`${projectUrl.split("/issues")[0]}/agile`);
  await a.getByRole("button", { name: "Agile settings" }).click();
  await a.getByPlaceholder("New role name").fill("Viewers");
  await a.getByRole("button", { name: "Add role" }).click();
  await a.getByText("Viewers").first().click();
  await a.getByRole("checkbox", { name: /bob/ }).check();
  await a.getByRole("button", { name: "Save configuration" }).click();
  // After a reload, the saved role has Bob in it.
  await a.waitForTimeout(1_500);
  await a.reload();
  await a.getByRole("button", { name: "Agile settings" }).click();
  await a.getByText("Viewers").first().waitFor({ timeout: 10_000 });
  await a
    .getByText(/1 member/)
    .first()
    .waitFor({ timeout: 10_000 });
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
