/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import { aiTextToHtml } from "./account-routes";
import { exportFile } from "./personal-routes";
import type { TEdgeContext } from "./router";
import { scope } from "./routes";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> & Record<string, unknown>[] };
};

const W = "/api/workspaces/acme";

describe("a person's own things on edge", () => {
  it("adds, edits and removes quick links, keeping only web addresses", async () => {
    const { context } = await createTestEdge();
    const made = await call(context, "POST", `${W}/quick-links/`, { url: "https://example.com/spec", title: "Spec" });
    expect(made.status).toBe(201);
    const id = String(made.data.id);
    expect((await call(context, "POST", `${W}/quick-links/`, { url: "javascript:alert(1)" })).status).toBe(400);
    await call(context, "PATCH", `${W}/quick-links/${id}/`, { title: "The spec" });
    expect((await call(context, "GET", `${W}/quick-links/`)).data).toEqual([
      expect.objectContaining({ id, url: "https://example.com/spec", title: "The spec" }),
    ]);
    expect((await call(context, "DELETE", `${W}/quick-links/${id}/`)).status).toBe(204);
    expect((await call(context, "GET", `${W}/quick-links/`)).data).toEqual([]);
  });

  it("keeps stickies, newest first, and finds them by text", async () => {
    const { context } = await createTestEdge();
    await call(context, "POST", `${W}/stickies/`, { name: "Groceries", description_html: "<p>milk</p>" });
    await call(context, "POST", `${W}/stickies/`, { name: "Ideas", description_html: "<p>dark mode</p>" });
    const all = (await call(context, "GET", `${W}/stickies/?per_page=20`)).data.results as { name: string }[];
    expect(all.map((s) => s.name)).toEqual(["Ideas", "Groceries"]);
    const found = (await call(context, "GET", `${W}/stickies/?query=milk`)).data.results as { name: string }[];
    expect(found.map((s) => s.name)).toEqual(["Groceries"]);
  });

  it("saves a draft and turns it into a real work item", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", `${W}/projects/`, { name: "Launch", identifier: "LCH" });
    const draft = await call(context, "POST", `${W}/draft-issues/`, { name: "Half an idea" });
    const list = (await call(context, "GET", `${W}/draft-issues/`)).data.results as { name: string }[];
    expect(list.map((d) => d.name)).toEqual(["Half an idea"]);
    // A draft needs a project before it can become a work item.
    expect((await call(context, "POST", `${W}/draft-to-issue/${String(draft.data.id)}/`, {})).status).toBe(400);
    const created = await call(context, "POST", `${W}/draft-to-issue/${String(draft.data.id)}/`, {
      project_id: String(project.data.id),
    });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ name: "Half an idea", project_id: String(project.data.id) });
    expect((await call(context, "GET", `${W}/draft-issues/`)).data.results).toEqual([]);
  });

  it("lists docs the person owns under Recents", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", `${W}/projects/`, { name: "Launch", identifier: "LCH" });
    await call(context, "POST", `${W}/projects/${String(project.data.id)}/pages/`, { name: "Roadmap" });
    const recents = (await call(context, "GET", `${W}/recent-visits/?entity_name=page`)).data;
    expect(recents).toEqual([
      expect.objectContaining({
        entity_name: "page",
        entity_data: expect.objectContaining({ name: "Roadmap" }) as unknown,
      }),
    ]);
  });
});

describe("workspace views, exports and webhooks on edge", () => {
  it("saves a workspace view with its filters, renames it and deletes it", async () => {
    const { context } = await createTestEdge();
    const made = await call(context, "POST", `${W}/views/`, {
      name: "Urgent everywhere",
      rich_filters: { priority: "urgent" },
    });
    expect(made.status).toBe(201);
    expect(made.data).toMatchObject({ name: "Urgent everywhere", rich_filters: { priority: "urgent" }, access: 0 });
    const id = String(made.data.id);
    await call(context, "PATCH", `${W}/views/${id}/`, { name: "Urgent" });
    expect((await call(context, "GET", `${W}/views/${id}/`)).data).toMatchObject({ name: "Urgent" });
    await call(context, "DELETE", `${W}/views/${id}/`);
    expect((await call(context, "GET", `${W}/views/`)).data).toEqual([]);
  });

  it("exports work items as CSV, with formulas made harmless, and keeps a history", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", `${W}/projects/`, { name: "Launch", identifier: "LCH" });
    const projectId = String(project.data.id);
    await call(context, "POST", `${W}/projects/${projectId}/issues/`, { name: "Write, then ship" });
    await call(context, "POST", `${W}/projects/${projectId}/issues/`, { name: "=HYPERLINK(1)" });

    const s = await scope(context, "acme");
    const csv = await exportFile(context, s, { provider: "csv", project: [projectId] });
    const csvText = String(csv.body);
    const lines = csvText.split("\r\n");
    expect(lines[0]).toBe(
      "ID,Project,Name,State,Priority,Assignees,Labels,Start date,Due date,Created by,Created at,Updated at"
    );
    expect(lines).toHaveLength(3);
    expect(csvText).toContain('"Write, then ship"');
    expect(csvText).toContain("'=HYPERLINK(1)");
    const json = JSON.parse(String((await exportFile(context, s, { provider: "json", project: [] })).body)) as {
      id: string;
    }[];
    expect(new Set(json.map((row) => row.id))).toEqual(new Set(["LCH-1", "LCH-2"]));
    // Excel: a zip (PK) holding the sheet, where the formula stays plain text.
    const xlsx = (await exportFile(context, s, { provider: "xlsx", project: [projectId] })).body as Uint8Array;
    expect(String.fromCharCode(xlsx[0]!, xlsx[1]!)).toBe("PK");
    const content = new TextDecoder().decode(xlsx);
    expect(content).toContain("xl/worksheets/sheet1.xml");
    expect(content).toContain('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(1)</t>');
    expect((await call(context, "POST", `${W}/export-issues/`, { provider: "pdf", project: [] })).status).toBe(400);

    expect((await call(context, "POST", `${W}/export-issues/`, { provider: "csv", project: [projectId] })).status).toBe(
      201
    );
    const history = (await call(context, "GET", `${W}/export-issues/`)).data.results as { provider: string }[];
    expect(history.map((h) => h.provider)).toEqual(["csv"]);
  });

  it("writes CSV cells safely: quotes, line breaks, formula signs, blanks and any language", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", `${W}/projects/`, { name: 'The "big" one', identifier: "BIG" });
    const projectId = String(project.data.id);
    for (const name of ['Say "hi"', "line one\nline two", "+1 vote", "-minus", "@mention", "日本語のタスク"])
      // oxlint-disable-next-line no-await-in-loop -- items keep their numbers in order
      await call(context, "POST", `${W}/projects/${projectId}/issues/`, { name });
    const csv = (await exportFile(context, await scope(context, "acme"), { provider: "csv", project: [projectId] }))
      .body;
    expect(csv).toContain('"Say ""hi"""');
    expect(csv).toContain('"line one\nline two"');
    expect(csv).toContain(",'+1 vote,");
    expect(csv).toContain(",'-minus,");
    expect(csv).toContain(",'@mention,");
    expect(csv).toContain("日本語のタスク");
    expect(csv).toContain('"The ""big"" one"');
    // Blank start and due dates stay empty cells, not "null".
    expect(csv).not.toContain("null");
  });

  it("exports only the work items a filter keeps, and skips projects it cannot see", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", `${W}/projects/`, { name: "Launch", identifier: "LCH" });
    const projectId = String(project.data.id);
    await call(context, "POST", `${W}/projects/${projectId}/issues/`, { name: "Fire", priority: "urgent" });
    await call(context, "POST", `${W}/projects/${projectId}/issues/`, { name: "Someday", priority: "low" });
    const s = await scope(context, "acme");
    const rows = async (input: Record<string, unknown>) =>
      (
        JSON.parse(String((await exportFile(context, s, { provider: "json", ...input })).body)) as { name: string }[]
      ).map((row) => row.name);
    expect(await rows({ project: [projectId], rich_filters: { priority__in: "urgent" } })).toEqual(["Fire"]);
    expect(await rows({ project: ["not-a-project-I-can-see"] })).toEqual([]);
  });

  it("keeps the newest 20 exports, newest first, and marks files from an earlier visit as expired", async () => {
    const { context } = await createTestEdge();
    for (let n = 0; n < 22; n += 1)
      // oxlint-disable-next-line no-await-in-loop -- history order is the point
      await call(context, "POST", `${W}/export-issues/`, { provider: n === 21 ? "json" : "csv", project: [] });
    const history = (await call(context, "GET", `${W}/export-issues/`)).data.results as {
      provider: string;
      status: string;
      url: string;
    }[];
    expect(history).toHaveLength(20);
    expect(history[0]!.provider).toBe("json");
    // Tests have no page, so no file is kept: exactly what a reload looks like.
    expect(history.every((h) => h.status === "expired" && h.url === "")).toBe(true);
  });

  it("keeps a view's id, owner and dates when it is edited", async () => {
    const { context } = await createTestEdge();
    const made = await call(context, "POST", `${W}/views/`, { name: "Mine" });
    const id = String(made.data.id);
    const edited = await call(context, "PATCH", `${W}/views/${id}/`, {
      id: "stolen",
      created_by: "someone-else",
      created_at: "2000-01-01",
      display_filters: { layout: "kanban" },
    });
    expect(edited.data).toMatchObject({
      id,
      created_by: made.data.created_by,
      created_at: made.data.created_at,
      display_filters: { layout: "kanban" },
    });
    expect((await call(context, "GET", `${W}/views/missing/`)).status).toBe(404);
  });

  it("passes webhooks to the server and shows its errors as sentences", async () => {
    const { context } = await createTestEdge();
    const bad = await call(context, "POST", `${W}/webhooks/`, { url: "http://insecure.example" });
    expect(bad).toMatchObject({ status: 400, data: { error: expect.stringContaining("https://") as unknown } });
    const made = await call(context, "POST", `${W}/webhooks/`, { url: "https://hooks.example.com/x", issue: true });
    expect(made.data).toMatchObject({ url: "https://hooks.example.com/x", secret_key: "plane_wh_test" });
    const id = String(made.data.id);
    // The secret is shown once.
    expect((await call(context, "GET", `${W}/webhooks/${id}/`)).data.secret_key).toBeUndefined();
    await call(context, "PATCH", `${W}/webhooks/${id}/`, { is_active: false });
    expect((await call(context, "GET", `${W}/webhooks/`)).data).toEqual([
      expect.objectContaining({ id, is_active: false }),
    ]);
    expect((await call(context, "POST", `${W}/webhooks/${id}/regenerate/`)).data.secret_key).toBe("plane_wh_new");
    await call(context, "DELETE", `${W}/webhooks/${id}/`);
    expect((await call(context, "GET", `${W}/webhooks/`)).data).toEqual([]);
  });
});

describe("account changes on edge", () => {
  it("changes your name from the profile form", async () => {
    const { context } = await createTestEdge();
    const updated = await call(context, "PATCH", "/api/users/me/", { first_name: "Alice", display_name: "Ally" });
    expect(updated.data).toMatchObject({ display_name: "Ally" });
    expect((await call(context, "GET", "/api/users/me/")).data).toMatchObject({ display_name: "Ally" });
  });

  it("invites someone with no account by email, lists the invitation and cancels it", async () => {
    const { context } = await createTestEdge();
    expect(
      (await call(context, "POST", `${W}/invitations/`, { emails: [{ email: "new.person@elsewhere.test", role: 15 }] }))
        .status
    ).toBe(201);
    const pending = (await call(context, "GET", `${W}/invitations/`)).data;
    expect(pending).toEqual([
      expect.objectContaining({ email: "new.person@elsewhere.test", role: 15, accepted: false }),
    ]);
    await call(context, "DELETE", `${W}/invitations/${String(pending[0]!.id)}/`);
    expect((await call(context, "GET", `${W}/invitations/`)).data).toEqual([]);
  });
});

describe("workspace settings and members on edge", () => {
  it("changes a member's role, removes them, and lets you leave", async () => {
    const { context } = await createTestEdge();
    await call(context, "POST", `${W}/invitations/`, { emails: [{ email: "bob@example.com", role: 15 }] });
    const bob = "user-bob@example.com";
    const promoted = await call(context, "PATCH", `${W}/members/${bob}/`, { role: 20 });
    expect(promoted.data).toMatchObject({ id: bob, role: 20 });
    expect((await call(context, "DELETE", `${W}/members/${bob}/`)).status).toBe(204);
    const ids = async () =>
      ((await call(context, "GET", `${W}/members/`)).data as unknown as { id: string }[]).map((m) => m.id);
    expect(await ids()).not.toContain(bob);
    expect((await call(context, "POST", `${W}/members/leave/`)).status).toBe(201);
    expect(await ids()).toEqual([]);
  });

  it("renames the workspace and deletes it", async () => {
    const { context } = await createTestEdge();
    const renamed = await call(context, "PATCH", `${W}/`, { name: "Acme Labs" });
    expect(renamed.data).toMatchObject({ name: "Acme Labs", slug: "acme" });
    // Fields edge does not keep (organization size, logo) leave the name alone.
    expect((await call(context, "PATCH", `${W}/`, { organization_size: "2-10" })).data).toMatchObject({
      name: "Acme Labs",
    });
    expect((await call(context, "DELETE", `${W}/`)).status).toBe(204);
    expect((await call(context, "GET", "/api/users/me/workspaces/")).data).toEqual([]);
  });
});

describe("profile picture and cover on edge", () => {
  it("saves the uploaded picture and cover with the profile, shows them, and removes them", async () => {
    const { context } = await createTestEdge();
    const me = (await call(context, "GET", "/api/users/me/")).data;
    const avatar = `/api/users/images/${String(me.id)}/avatar/a1`;
    const saved = await call(context, "PATCH", "/api/users/me/", {
      avatar_url: avatar,
      cover_image_url: `/api/users/images/${String(me.id)}/cover/c1`,
    });
    expect(saved.data).toMatchObject({
      avatar_url: avatar,
      cover_image_url: expect.stringContaining("/cover/") as unknown,
    });
    // Teammates see the picture in the member list.
    const members = (await call(context, "GET", `${W}/members/`)).data as unknown as {
      member: { avatar_url: string };
    }[];
    expect(members[0]!.member.avatar_url).toBe(avatar);
    // Removing: the old upload is let go, and the profile clears.
    expect((await call(context, "DELETE", "/api/assets/v2/user-assets/a1/")).status).toBe(204);
    const cleared = await call(context, "PATCH", "/api/users/me/", { avatar_url: "", cover_image_url: null });
    expect(cleared.data).toMatchObject({ avatar_url: "", cover_image_url: null });
  });
});

describe("publish, AI, logo and account deletion on edge", () => {
  it("publishes a project, updates it and takes it down", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", `${W}/projects/`, { name: "Launch", identifier: "LCH" });
    const D = `${W}/projects/${String(project.data.id)}/project-deploy-boards`;
    expect((await call(context, "GET", `${D}/`)).data).toEqual({});
    const made = await call(context, "POST", `${D}/`, { is_comments_enabled: false, view_props: { kanban: true } });
    expect(made.data.anchor).toMatch(/^[0-9a-f]{32}$/);
    await call(context, "PATCH", `${D}/${String(made.data.id)}/`, { view_props: { list: true } });
    expect((await call(context, "GET", `${D}/`)).data).toMatchObject({ view_props: { list: true } });
    expect((await call(context, "DELETE", `${D}/${String(made.data.id)}/`)).status).toBe(204);
    expect((await call(context, "GET", `${D}/`)).data).toEqual({});
  });

  it("asks the AI with Plane's fields, and makes its answer safe to insert", async () => {
    const { context } = await createTestEdge();
    const asked = await call(context, "POST", `${W}/ai-assistant/`, { prompt: "Login page", task: "Describe it" });
    expect(asked.data.response).toBe('Answer to "Describe it" about "Login page"');
    expect(
      (await call(context, "POST", `${W}/rephrase-grammar/`, { task: "ASK_ANYTHING", text_input: "Hi" })).data
    ).toEqual({
      response: 'Answer to "Hi"',
    });
    expect(aiTextToHtml('Plan:\n\n- **First** <img src=x onerror=alert(1)>\n- Second\n\nDone & "dusted"')).toBe(
      "<p>Plan:</p><ul><li><strong>First</strong> &lt;img src=x onerror=alert(1)&gt;</li><li>Second</li></ul><p>Done &amp; &quot;dusted&quot;</p>"
    );

    const draft = await call(context, "POST", `${W}/projects/p1/ai/draft-work-item`, {
      prompt: "Fix dark theme dropdown",
    });
    expect(draft).toMatchObject({
      status: 201,
      data: { draft: { name: "Fix dark theme dropdown", priority: "medium" } },
    });

    expect(await call(context, "POST", `${W}/projects/p1/intake/w1/auto-triage`, {})).toMatchObject({
      data: { applied: { workItemId: "w1" } },
    });
    expect(
      (await call(context, "POST", `${W}/projects/p1/ai/parse-filter`, { query: "Priya bugs" })).data.summary
    ).toBe("Priya bugs");
    expect((await call(context, "POST", `${W}/projects/p1/work-items/w1/ai/split`, {})).data.tasks).toHaveLength(1);
    expect(await call(context, "POST", `${W}/projects/p1/ai/weekly-recap`, {})).toMatchObject({
      data: { stats: { completedThisWeek: 1 } },
    });
    expect(await call(context, "POST", `${W}/projects/p1/cycles/c1/ai/wrap-up`, {})).toMatchObject({
      data: { cycle: { id: "c1" } },
    });
  });

  it("saves the workspace logo and removes it", async () => {
    const { context } = await createTestEdge();
    const logo = "/api/assets/v2/workspaces/acme/abc/";
    expect((await call(context, "PATCH", `${W}/`, { logo_url: logo })).data).toMatchObject({ logo_url: logo });
    expect((await call(context, "PATCH", `${W}/`, { logo_url: null })).data).toMatchObject({ logo_url: null });
  });

  it("explains why your account cannot be deleted while you are the only admin", async () => {
    const { context } = await createTestEdge();
    const refused = await call(context, "DELETE", "/api/users/me/");
    expect(refused).toMatchObject({
      status: 409,
      data: { error: expect.stringContaining("only admin of Acme") as unknown },
    });
  });
});

describe("joining, invite roles, activity download and version history on edge", () => {
  it("joins a project as yourself, as a member", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", `${W}/projects/`, { name: "Launch", identifier: "LCH" });
    const JOIN = "/api/users/me/workspaces/acme/projects/invitations/";
    expect((await call(context, "POST", JOIN, { project_ids: [] })).status).toBe(400);
    expect((await call(context, "POST", JOIN, { project_ids: ["missing"] })).status).toBe(404);
    // The server decides who may join (apps/edge test/join-and-history.test.ts); here the request
    // is sent as the person's own membership.
    const joined = await call(context, "POST", JOIN, { project_ids: [String(project.data.id)] });
    expect(joined).toMatchObject({ status: 201, data: { message: "Joined" } });
  });

  it("changes a waiting invitation's role", async () => {
    const { context } = await createTestEdge();
    await call(context, "POST", `${W}/invitations/`, { emails: [{ email: "new.person@elsewhere.test", role: 15 }] });
    const [invite] = (await call(context, "GET", `${W}/invitations/`)).data as unknown as { id: string }[];
    expect((await call(context, "PATCH", `${W}/invitations/${invite!.id}/`, { role: 5 })).data).toMatchObject({
      role: 5,
    });
    expect((await call(context, "GET", `${W}/invitations/`)).data).toEqual([expect.objectContaining({ role: 5 })]);
  });

  it("downloads a day's activity as CSV", async () => {
    const { context } = await createTestEdge();
    const me = (await call(context, "GET", "/api/users/me/")).data;
    const today = new Date().toISOString().slice(0, 10);
    const csv = (await call(context, "POST", `${W}/user-activity/${String(me.id)}/export/`, { date: today }))
      .data as unknown as string;
    expect(csv.split("\r\n")[0]).toBe("Project,Work item,Title,Action,Field,Old value,New value,Time (UTC)");
    expect(
      (await call(context, "POST", `${W}/user-activity/${String(me.id)}/export/`, { date: "yesterday" })).status
    ).toBe(400);
  });

  it("shows version history for work items and intake items", async () => {
    const { context } = await createTestEdge();
    for (const kind of ["work-items", "intake-work-items"]) {
      const base = `${W}/projects/p1/${kind}/item-1/description-versions`;
      // oxlint-disable-next-line no-await-in-loop -- one kind at a time
      const list = await call(context, "GET", `${base}/`);
      expect(list.data).toMatchObject({ total_results: 1, results: [expect.objectContaining({ id: "v1" })] });
      // oxlint-disable-next-line no-await-in-loop
      expect((await call(context, "GET", `${base}/v1/`)).data).toMatchObject({ description_html: "<p>Earlier</p>" });
    }
  });
});
