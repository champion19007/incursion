// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- test steps run sequentially */

// The MCP tools beyond the basics in mcp.test.ts: what they do, who may use them, and the
// 2026-07-28 protocol.

import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { markdownToHtml, pageUpdate } from "../src/mcp/markdown";
import { MCP_TOOLS } from "../src/mcp/tools";
import { call, callJson, createWorkspace, signup, type TTestUser } from "./helpers";
import { expectCommitted, op, setupProject } from "./sync-helpers";

type TArgs = Record<string, unknown>;
type TRow = Record<string, unknown>;
type TReply = {
  result?: { isError?: boolean; content: { text: string }[]; structuredContent?: TRow } & TRow;
  error?: { code: number; message: string; data?: TRow };
};

const rpc = (user: TTestUser, method: string, params: TArgs = {}, path = "/api/v1/mcp") =>
  callJson<TReply>(path, { token: user.token, origin: null, body: { jsonrpc: "2.0", id: 1, method, params } });

const attempt = async (user: TTestUser, name: string, args: TArgs) => {
  const { body } = await rpc(user, "tools/call", { name, arguments: args });
  expect(body.error, `${name}: ${JSON.stringify(body)}`).toBeUndefined();
  return body.result!;
};

const run = async <T = TRow>(user: TTestUser, name: string, args: TArgs): Promise<T> => {
  const result = await attempt(user, name, args);
  expect(result.isError, `${name}: ${result.content[0]!.text}`).toBe(false);
  expect(result.structuredContent).toEqual(JSON.parse(result.content[0]!.text));
  return result.structuredContent as T;
};

type TList = { items: TRow[]; next_cursor?: string };

/** The project from setupProject with intake turned on, and someone from another workspace. */
const fixture = async () => {
  const p = await setupProject();
  const stranger = await signup("stranger");
  await createWorkspace(stranger, "elsewhere");
  expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { inbox_view: 1 })));
  const ws = { workspace_slug: p.workspace.slug };
  const project = { ...ws, project_id: "ALP" };
  return { owner: p.member, guest: p.guest, nonMember: p.outsider, outsider: stranger, ws, project };
};

describe("MCP tools", () => {
  let f: Awaited<ReturnType<typeof fixture>>;
  beforeAll(async () => {
    f = await fixture();
  });

  it("finds work across projects, pages through it and keeps rows small", async () => {
    const { owner, ws, project } = f;
    const me = await run(owner, "get_me", {});
    expect(me).toMatchObject({ user_id: owner.id, email: owner.email });
    await run(owner, "create_project", { ...ws, name: "Web", identifier: "WEB" });
    const first = await run(owner, "create_work_item", {
      ...ws,
      project_id: "WEB",
      name: "Fix login",
      description: "Steps:\n\n- open **page**\n- <script>x</script>",
      assignee_ids: ["me"],
      priority: "high",
    });
    expect(first).toMatchObject({ key: "WEB-1", assignee_ids: [owner.id], state_group: "backlog" });
    expect(first.url).toMatch(/\/browse\/WEB-1\/$/);
    const second = await run(owner, "create_work_item", { ...project, name: "Rotate keys" });

    const find = async (args: TArgs) =>
      (await run<TList>(owner, "list_work_items", { ...ws, ...args })).items.map((row) => row.key);
    expect(await find({ assignee_id: "me" })).toEqual(["WEB-1"]);
    expect(await find({ assignee_id: "none", search: "ROTATE" })).toEqual([second.key]);
    expect(await find({ search: "open" })).toEqual(["WEB-1"]);
    expect(await find({ search: "web-1" })).toEqual(["WEB-1"]);
    expect(await find({ project_id: "WEB", priority: "low" })).toEqual([]);
    expect(await find({ updated_since: "2999-01-01" })).toEqual([]);

    const page = await run<TList>(owner, "list_work_items", { ...ws, limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).not.toHaveProperty("description_html");
    const next = await run<TList>(owner, "list_work_items", { ...ws, limit: 1, cursor: page.next_cursor });
    expect(next.items[0]!.key).not.toBe(page.items[0]!.key);

    // A guest finds only what they filed, and the pages count only that.
    expect(await run<TList>(f.guest, "list_work_items", { ...ws, limit: 1 })).toEqual({ items: [] });

    const detail = await run(owner, "get_work_item", { ...ws, work_item_id: "WEB-1" });
    expect(detail.description_html).toContain("<strong>page</strong>");
    expect(detail.description_html).toContain("&lt;script&gt;");
  });

  it("connects work items: sub-items, epics, relations, links, cycles and modules", async () => {
    const { owner, ws, project } = f;
    const make = (name: string, args: TArgs = {}) => run(owner, "create_work_item", { ...project, name, ...args });
    const epic = await make("Payments", { kind: "epic" });
    const parent = await make("Checkout", { epic_ids: [epic.key] });
    const child = await make("Card form", { parent_id: parent.key });
    expect(parent).toMatchObject({ kind: "story", epic_ids: [epic.id] });
    expect(child).toMatchObject({ kind: "task", parent_id: parent.id });

    await run(owner, "create_relation", { ...ws, work_item_id: parent.key, type: "blocking", related_id: child.key });
    await run(owner, "create_link", { ...ws, work_item_id: parent.key, url: "https://example.com/pr/1", title: "PR" });
    const detail = await run(owner, "get_work_item", { ...ws, work_item_id: parent.key });
    expect(detail).toMatchObject({
      sub_items: [{ key: child.key }],
      relations: [{ type: "blocking", work_item: { key: child.key } }],
      links: [{ title: "PR" }],
    });
    expect(await run(owner, "get_work_item", { ...ws, work_item_id: child.key })).toMatchObject({
      relations: [{ type: "blocked_by", work_item: { key: parent.key } }],
    });
    const inEpic = await run<TList>(owner, "list_work_items", { ...ws, epic_id: epic.key });
    expect(inEpic.items.map((row) => row.key)).toEqual([parent.key]);
    const epics = await run<TList>(owner, "list_work_items", { ...project, kind: "epic" });
    expect(epics.items.map((row) => row.key)).toEqual([epic.key]);

    const cycle = await run(owner, "create_cycle", { ...project, name: "Sprint 1" });
    const module = await run(owner, "create_module", { ...project, name: "Billing" });
    const dates = { start_date: "2099-12-01", end_date: "2099-12-14" };
    expect(await run(owner, "update_cycle", { ...ws, cycle_id: cycle.id, ...dates })).toMatchObject(dates);
    expect(
      await run(owner, "update_module", { ...ws, module_id: module.id, status: "in-progress", lead_id: "me" })
    ).toMatchObject({ status: "in-progress", lead_id: owner.id });
    const planned = await run(owner, "update_work_item", {
      ...ws,
      work_item_id: child.key,
      cycle_id: cycle.id,
      module_ids: [module.id],
      target_date: "2099-12-10",
    });
    expect(planned).toMatchObject({ cycle_id: cycle.id, module_ids: [module.id], target_date: "2099-12-10" });
    const cleared = await run(owner, "update_work_item", {
      ...ws,
      work_item_id: child.key,
      parent_id: null,
      cycle_id: null,
    });
    expect(cleared).not.toHaveProperty("parent_id");
    expect(cleared).not.toHaveProperty("cycle_id");
  });

  it("files and triages intake, which stays out of work item lists until accepted", async () => {
    const { owner, guest, ws, project } = f;
    const request = await run(guest, "create_intake_item", { ...project, name: "Dark mode please" });
    const { key } = request.work_item as TRow;
    expect(request.status).toBe("pending");
    const keys = async () =>
      (await run<TList>(owner, "list_work_items", { ...ws, search: "dark mode" })).items.map((row) => row.key);
    expect(await keys()).toEqual([]);
    expect((await run<TList>(owner, "list_intake_items", project)).items).toHaveLength(1);

    const triage = (args: TArgs) => run(owner, "update_intake_item", { ...ws, work_item_id: key, ...args });
    expect(await triage({ status: "snoozed", snoozed_till: "2999-01-01" })).toMatchObject({
      status: "snoozed",
      snoozed_till: "2999-01-01T00:00:00.000Z",
    });
    expect(await triage({ status: "accepted" })).toMatchObject({ status: "accepted" });
    expect(await keys()).toEqual([key]);
    expect((await run<TList>(owner, "list_intake_items", project)).items).toHaveLength(0);
  });

  it("writes docs the editor can open, and adds to them without losing what is there", async () => {
    const { owner, ws, project } = f;
    const page = await run(owner, "create_page", { ...project, title: "Plan", content: "# Goal\n\nShip it" });
    expect(page).toMatchObject({ name: "Plan", visibility: "public", content_html: "<h1>Goal</h1>\n<p>Ship it</p>" });
    await run(owner, "update_page", { ...ws, page_id: page.id, title: "Plan B", content: "- one" });
    const appended = await run(owner, "get_page", { ...ws, page_id: page.id });
    expect(appended.name).toBe("Plan B");
    expect(appended.content_html).toMatch(/Ship it[\s\S]*<li>one<\/li>/);

    const stored = await call(`/api/workspaces/${ws.workspace_slug}/pages/${String(page.id)}/content`, {
      token: owner.token,
    });
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(await stored.arrayBuffer()));
    expect(doc.getXmlFragment("title").toString()).toBe('<heading level="1">Plan B</heading>');
    expect(doc.getXmlFragment("default").toString()).toBe(
      '<heading level="1">Goal</heading><paragraph>Ship it</paragraph><bulletlist><listitem><paragraph>one</paragraph></listitem></bulletlist>'
    );

    const replaced = await run(owner, "update_page", { ...ws, page_id: page.id, content: "New", mode: "replace" });
    expect(replaced.content_html).toBe("<p>New</p>");
    // What was replaced can be brought back, although the last automatic version is seconds old.
    const { body: versions } = await callJson<TRow[]>(
      `/api/workspaces/${ws.workspace_slug}/pages/${String(page.id)}/versions`,
      { token: owner.token }
    );
    expect(versions.some((version) => /Ship it[\s\S]*<li>one<\/li>/.test(String(version.description_html)))).toBe(true);
    expect((await run<TList>(owner, "list_pages", { ...ws, search: "plan b" })).items).toHaveLength(1);
  });

  it("tracks goals and initiatives", async () => {
    const { owner, ws, project } = f;
    const goal = await run(owner, "create_goal", { ...project, title: "Faster checkout" });
    await run(owner, "update_goal", { ...ws, goal_id: goal.id, status: "active" });
    expect((await run<TList>(owner, "list_goals", project)).items[0]).toMatchObject({
      status: "active",
      key_results: [],
    });

    const { id } = await run(owner, "create_initiative", { ...ws, name: "Expansion", owner_id: "me" });
    const initiative = { ...ws, initiative_id: id };
    await run(owner, "update_initiative", { ...initiative, status: "active" });
    const milestone = await run(owner, "create_milestone", { ...initiative, name: "Beta" });
    await run(owner, "update_milestone", { ...initiative, milestone_id: milestone.id, done: true });
    await run(owner, "create_initiative_update", { ...initiative, health: "at_risk", body: "Late" });
    expect(await run(owner, "get_initiative", initiative)).toMatchObject({
      status: "active",
      owner_id: owner.id,
      milestones: [{ name: "Beta", done: true }],
      updates: [{ health: "at_risk", body: "Late" }],
    });
    expect((await run<TList>(owner, "list_initiatives", ws)).items[0]).toMatchObject({ health: "at_risk" });
  });

  it("refuses people without access, for every tool", async () => {
    const { owner, guest, nonMember, outsider, ws, project } = f;
    const make = (tool: string, args: TArgs) => run(owner, tool, { ...ws, ...args });
    const item = await make("create_work_item", { project_id: "ALP", name: "Hidden" });
    const other = await make("create_work_item", { project_id: "ALP", name: "Hidden too" });
    const comment = await make("create_comment", { work_item_id: item.key, comment: "Private" });
    const relation = await make("create_relation", {
      work_item_id: item.key,
      type: "blocked_by",
      related_id: other.key,
    });
    const link = await make("create_link", { work_item_id: item.key, url: "https://example.com" });
    const cycle = await make("create_cycle", { project_id: "ALP", name: "C" });
    const module = await make("create_module", { project_id: "ALP", name: "M" });
    const page = await make("create_page", { project_id: "ALP", title: "Hidden" });
    const goal = await make("create_goal", { project_id: "ALP", title: "G" });
    const initiative = { ...ws, initiative_id: (await make("create_initiative", { name: "I" })).id };
    const milestone = await run(owner, "create_milestone", { ...initiative, name: "M1" });
    const request = await make("create_intake_item", { project_id: "ALP", name: "Hidden request" });

    const itemArgs = { ...ws, work_item_id: item.key };
    const byComment = { ...ws, comment_id: comment.id };
    // "empty" is an answer with nothing in it: the list covers only what the person can see.
    // Everything not named is refused. Initiatives belong to the workspace, so any member uses them.
    type TAccess = "refused" | "empty" | "allowed";
    const cases: [tool: string, args: TArgs, guest?: TAccess, nonMember?: TAccess][] = [
      ["update_project", { ...project, name: "Secret 2" }],
      ["list_work_items", { ...project, search: "hidden" }, "empty"],
      ["list_work_items", { ...ws, search: "hidden" }, "empty", "empty"],
      ["list_work_items", { ...project, kind: "story" }],
      ["get_work_item", itemArgs],
      ["get_work_item", { ...ws, work_item_id: item.id }],
      ["create_work_item", { ...project, name: "Epic", kind: "epic" }],
      ["update_work_item", { ...itemArgs, kind: "issue" }],
      ["create_relation", { ...itemArgs, type: "relates_to", related_id: other.key }],
      ["delete_relation", { ...ws, relation_id: relation.relation_id }],
      ["create_link", { ...itemArgs, url: "https://example.com/2" }],
      ["delete_link", { ...ws, link_id: link.id }],
      ["update_comment", { ...byComment, comment: "Changed" }],
      ["delete_comment", byComment],
      ["list_intake_items", project, "allowed"],
      // Guests file requests in the app too; that is what intake is for.
      ["create_intake_item", { ...project, name: "A request" }, "allowed"],
      ["update_intake_item", { ...ws, work_item_id: (request.work_item as TRow).key, status: "declined" }],
      ["update_cycle", { ...ws, cycle_id: cycle.id, name: "C2" }],
      ["update_module", { ...ws, module_id: module.id, name: "M2" }],
      ["list_pages", project, "empty"],
      ["list_pages", { ...ws, search: "hidden" }, "empty", "empty"],
      ["get_page", { ...ws, page_id: page.id }],
      ["create_page", { ...project, title: "New" }],
      ["update_page", { ...ws, page_id: page.id, content: "Changed" }],
      ["list_goals", project],
      ["create_goal", { ...project, title: "New" }],
      ["update_goal", { ...ws, goal_id: goal.id, title: "Changed" }],
      ["list_initiatives", ws, "refused", "allowed"],
      ["get_initiative", initiative, "refused", "allowed"],
      ["create_initiative", { ...ws, name: "New" }, "refused", "allowed"],
      ["update_initiative", { ...initiative, name: "Changed" }, "refused", "allowed"],
      ["create_initiative_update", { ...initiative, health: "on_track" }, "refused", "allowed"],
      ["create_milestone", { ...initiative, name: "New" }, "refused", "allowed"],
      ["update_milestone", { ...initiative, milestone_id: milestone.id, done: true }, "refused", "allowed"],
    ];

    for (const [name, args, guestAccess = "refused", nonMemberAccess = "refused"] of cases) {
      for (const [who, user, access] of [
        ["outsider", outsider, "refused"],
        ["guest", guest, guestAccess],
        ["non-member", nonMember, nonMemberAccess],
      ] as const) {
        const result = await attempt(user, name, args);
        const label = `${name} as ${who}: ${result.content[0]!.text}`;
        expect(result.isError, label).toBe(access === "refused");
        expect(result.content[0]!.text, label).not.toContain("internal_error");
        if (access === "empty") expect(result.structuredContent!.items, label).toEqual([]);
        if (name === "list_intake_items") expect(result.content[0]!.text, label).not.toContain("Hidden request");
      }
      // The same call works for the owner, so it was refused for who asked and not for what was asked.
      await run(owner, name, args);
    }

    // A tool added later has to be added here too. The rest are covered by mcp.test.ts.
    const older =
      "list_workspaces get_workspace list_projects get_project create_project delete_work_item list_comments create_comment list_states list_labels list_cycles list_modules list_workspace_members list_project_members create_label create_cycle create_module";
    const covered = new Set([...older.split(" "), "get_me", ...cases.map(([name]) => name)]);
    expect(MCP_TOOLS.map((tool) => tool.name).filter((name) => !covered.has(name))).toEqual([]);
  });

  it("explains bad arguments and offers a read-only address", async () => {
    const { owner, ws, project } = f;
    const text = async (name: string, args: TArgs) => {
      const result = await attempt(owner, name, args);
      expect(result.isError).toBe(true);
      return result.content[0]!.text;
    };
    expect(await text("get_project", ws)).toBe("Error: missing required: project_id");
    expect(await text("get_project", { ...project, id: "x" })).toContain("unknown argument 'id'");
    expect(await text("create_work_item", { ...project, name: "x", priority: "asap" })).toContain(
      "must be one of: urgent"
    );
    expect(await text("create_work_item", { ...project, name: "x", label_ids: "bug" })).toContain("a list of strings");
    expect(await text("create_work_item", { ...project, name: "x", target_date: "soon" })).toBe(
      "Error: invalid_field: target_date"
    );
    expect(await text("get_work_item", { ...ws, work_item_id: 1 })).toContain("Give project_id too");
    expect(await text("list_projects", { workspace_slug: "no-such-place" })).toContain("list_workspaces");

    const readonly = "/api/v1/mcp/readonly";
    const names = ((await rpc(owner, "tools/list", {}, readonly)).body.result!.tools as { name: string }[]).map(
      (t) => t.name
    );
    expect(names).toContain("list_work_items");
    expect(names.filter((name) => !/^(list|get)_/.test(name))).toEqual([]);
    const refused = await rpc(
      owner,
      "tools/call",
      { name: "create_label", arguments: { ...project, name: "x" } },
      readonly
    );
    expect(refused.body.error?.code).toBe(-32602);
  });

  it("speaks the 2026-07-28 protocol, which has no handshake", async () => {
    const { owner } = f;
    const version = "2026-07-28";
    const modern = (method: string, params: TArgs = {}, headers: Record<string, string> = {}, asked = version) =>
      callJson<TReply>("/api/v1/mcp", {
        token: owner.token,
        origin: null,
        headers: { "mcp-protocol-version": asked, "mcp-method": method, ...headers },
        body: {
          jsonrpc: "2.0",
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              "io.modelcontextprotocol/protocolVersion": asked,
              "io.modelcontextprotocol/clientCapabilities": {},
            },
          },
        },
      });

    const discover = await modern("server/discover");
    expect(discover.body.result).toMatchObject({
      resultType: "complete",
      capabilities: { tools: {} },
      cacheScope: "public",
    });
    expect(discover.body.result!.supportedVersions).toContain(version);
    expect((await modern("tools/list")).body.result).toMatchObject({ resultType: "complete", ttlMs: 3_600_000 });
    const me = { name: "get_me", arguments: {} };
    expect((await modern("tools/call", me, { "mcp-name": "get_me" })).body.result).toMatchObject({ isError: false });
    expect((await modern("tools/call", me, { "mcp-name": `=?base64?${btoa("get_me")}?=` })).status).toBe(200);

    const missing = await modern("tools/call", me);
    expect([missing.status, missing.body.error?.code]).toEqual([400, -32020]);
    const unsupported = await modern("tools/list", {}, {}, "2099-01-01");
    expect([unsupported.status, unsupported.body.error?.code]).toEqual([400, -32022]);
    expect(unsupported.body.error?.data).toMatchObject({ requested: "2099-01-01" });
    const gone = await modern("ping");
    expect([gone.status, gone.body.error?.code]).toEqual([404, -32601]);
  });

  it("turns Markdown into shapes the editor accepts", () => {
    const shape = (content: string) => {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, pageUpdate(null, { content }));
      return doc.getXmlFragment("default").toString();
    };
    // A list item starts with a paragraph, and inline code carries no other mark.
    expect(shape("1. ```js\n   x\n   ```")).toBe(
      '<orderedlist start="1"><listitem><paragraph></paragraph><codeblock language="js">x</codeblock></listitem></orderedlist>'
    );
    expect(shape("**a `b`**")).toBe("<paragraph><bold>a </bold><code>b</code></paragraph>");
    expect(shape("")).toBe("<paragraph></paragraph>");
    expect(markdownToHtml("[x](javascript:alert(1))")).not.toContain("href");
  });
});
