// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// A doc's comments, readers, followers and public copy (workspace/page-extras.ts, migration 58).

import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { call, callJson } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

type TExtras = {
  can_edit: boolean;
  following: boolean;
  comments: { id: string; body: string; created_by: string }[];
  published: { anchor: string } | null;
  views: { total: number; unique: number; viewers: { user_id: string; views: number }[] };
  contributors: { user_id: string }[];
  nested_pages: number;
};

const setup = async (fields: Record<string, unknown> = {}) => {
  const p = await setupProject();
  const pageId = uuid();
  expectCommitted(
    await p.run(p.member, op("page", "create", pageId, { project_id: p.projectId, name: "Plan", ...fields }))
  );
  const base = `/api/workspaces/${p.workspace.slug}/pages/${pageId}`;
  const extras = async (token: string) => callJson<TExtras>(`${base}/extras`, { token });
  return { ...p, pageId, base, extras };
};

describe("doc comments", () => {
  it("lets readers comment and delete only their own comments", async () => {
    const p = await setup();
    const added = await callJson<{ id: string }>(`${p.base}/comments`, {
      token: p.member2.token,
      body: { body: "  Looks good  " },
    });
    expect(added.status).toBe(201);
    expect((await callJson(`${p.base}/comments`, { token: p.member2.token, body: { body: " " } })).body).toMatchObject({
      error: "invalid_body",
    });

    const { body } = await p.extras(p.member.token);
    expect(body.comments).toEqual([expect.objectContaining({ body: "Looks good", created_by: p.member2.id })]);

    const remove = (token: string) => call(`${p.base}/comments/${added.body.id}`, { method: "DELETE", token });
    expect((await remove(p.member.token)).status).toBe(403);
    expect((await remove(p.member2.token)).status).toBe(204);
    expect((await p.extras(p.member.token)).body.comments).toEqual([]);
  });

  it("hides everything from people who cannot read the doc", async () => {
    const p = await setup({ access: 1 });
    expect((await p.extras(p.member2.token)).status).toBe(404);
    expect((await callJson(`${p.base}/comments`, { token: p.member2.token, body: { body: "hi" } })).status).toBe(404);
  });
});

describe("doc analytics and following", () => {
  it("counts views per reader and lists the owner as a contributor", async () => {
    const p = await setup();
    const responses = await Promise.all(
      [p.member2.token, p.member2.token, p.member.token].map((token) =>
        call(`${p.base}/views`, { method: "POST", token })
      )
    );
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    const { body } = await p.extras(p.member.token);
    expect(body.views).toMatchObject({ total: 3, unique: 2 });
    expect(body.views.viewers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ user_id: p.member2.id, views: 2 }),
        expect.objectContaining({ user_id: p.member.id, views: 1 }),
      ])
    );
    expect(body.contributors.map((c) => c.user_id)).toEqual([p.member.id]);

    // Docs > Home lists what each person opened, for that person only.
    const viewed = await callJson<{ views: { page_id: string }[] }>(
      `/api/workspaces/${p.workspace.slug}/viewed-pages`,
      {
        token: p.member2.token,
      }
    );
    expect(viewed.body.views.map((view) => view.page_id)).toEqual([p.pageId]);
    const none = await callJson<{ views: unknown[] }>(`/api/workspaces/${p.workspace.slug}/viewed-pages`, {
      token: p.admin.token,
    });
    expect(none.body.views).toEqual([]);
  });

  it("follows and unfollows a doc", async () => {
    const p = await setup();
    const follow = (following: boolean) =>
      call(`${p.base}/follow`, { method: "PUT", token: p.member2.token, body: { following } });
    const followed = async () =>
      (
        await callJson<{ page_ids: string[] }>(`/api/workspaces/${p.workspace.slug}/followed-pages`, {
          token: p.member2.token,
        })
      ).body.page_ids;

    expect((await follow(true)).status).toBe(200);
    expect((await p.extras(p.member2.token)).body.following).toBe(true);
    expect(await followed()).toEqual([p.pageId]);
    await follow(false);
    expect(await followed()).toEqual([]);
  });
});

describe("publishing a doc", () => {
  it("serves an escaped public copy until it is taken down or made private", async () => {
    const p = await setup();
    const doc = new Y.Doc();
    const heading = new Y.XmlElement("heading");
    heading.setAttribute("level", "2");
    heading.insert(0, [new Y.XmlText("Goals")]);
    const paragraph = new Y.XmlElement("paragraph");
    const text = new Y.XmlText();
    text.insert(0, "<script>alert(1)</script> ship it", { bold: true });
    paragraph.insert(0, [text]);
    doc.getXmlFragment("default").insert(0, [heading, paragraph]);
    const update = Y.encodeStateAsUpdate(doc);
    const saved = await call(`${p.base}/content`, {
      method: "PUT",
      token: p.member.token,
      body: { description_binary: btoa(String.fromCharCode(...update)), description_html: "<p></p>" },
    });
    expect(saved.status).toBe(200);

    const publish = (token: string, published: boolean) =>
      callJson<{ anchor: string | null }>(`${p.base}/publish`, { method: "PUT", token, body: { published } });
    // Guests do not see docs unless the project lets them; either way they cannot publish.
    expect((await publish(p.guest.token, true)).status).toBe(404);
    const { body } = await publish(p.member.token, true);
    expect(body.anchor).toMatch(/^[0-9a-f]{32}$/);
    expect((await p.extras(p.member.token)).body.published?.anchor).toBe(body.anchor);

    const publicPath = `/spaces/pages/${p.workspace.slug}/${body.anchor}`;
    const page = await call(publicPath, { origin: null });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("<h2>Goals</h2>");
    expect(html).toContain("<strong>&lt;script&gt;alert(1)&lt;/script&gt; ship it</strong>");
    expect(html).not.toContain("<script>");

    expectCommitted(await p.run(p.member, op("page", "update", p.pageId, { access: 1 })));
    expect((await call(publicPath, { origin: null })).status).toBe(404);
    expect((await publish(p.member.token, true)).body).toMatchObject({ error: "private_page" });
    expectCommitted(await p.run(p.member, op("page", "update", p.pageId, { access: 0 })));
    expect((await call(publicPath, { origin: null })).status).toBe(200);
    await publish(p.member.token, false);
    expect((await call(publicPath, { origin: null })).status).toBe(404);
  });
});
