// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Docs (pages): who sees and changes them, and how their document is stored and merged.

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { dropOrphanContents } from "../src/workspace/pages";
import { WORKSPACE_MIGRATIONS } from "../src/workspace/schema";
import { call, callJson, type TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const makePage = async (p: TProject, actor: TTestUser, fields: Record<string, unknown> = {}) => {
  const pageId = uuid();
  expectCommitted(
    await p.run(actor, op("page", "create", pageId, { project_id: p.projectId, name: "Spec", ...fields }))
  );
  return pageId;
};

/** A document as the editor stores it: one block of this kind holding this text. */
const docOf = (kind: string, text: string) => {
  const doc = new Y.Doc();
  const block = new Y.XmlElement(kind);
  block.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment("default").insert(0, [block]);
  return doc;
};

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const contentPath = (p: TProject, pageId: string) => `/api/workspaces/${p.workspace.slug}/pages/${pageId}/content`;

const save = (p: TProject, actor: TTestUser, pageId: string, update: Uint8Array, html = "<p>x</p>") =>
  callJson(contentPath(p, pageId), {
    method: "PUT",
    token: actor.token,
    body: { description_binary: base64(update), description_html: html },
  });

const load = async (p: TProject, actor: TTestUser, pageId: string) => {
  const response = await call(contentPath(p, pageId), { token: actor.token });
  return {
    status: response.status,
    canEdit: response.headers.get("x-can-edit"),
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
};

describe("pages", () => {
  it("belong to their creator; a private one is invisible to others", async () => {
    const p = await setupProject();
    const publicId = await makePage(p, p.member);
    const privateId = await makePage(p, p.member, { access: 1 });
    expect(await p.sql("SELECT owned_by FROM pages WHERE id = ?", publicId)).toEqual([{ owned_by: p.member.id }]);
    expectCommitted(await p.run(p.member2, op("page", "update", publicId, { name: "Renamed" })));
    expectRejected(await p.run(p.member2, op("page", "update", privateId, { name: "x" })), 404, "page_not_found");
    const seen = await p.snapshot(p.member2);
    expect(seen.ok && seen.value.entities.page.map((page) => page.id)).toEqual([publicId]);
    // Only the owner changes access.
    expectRejected(await p.run(p.member2, op("page", "update", publicId, { access: 1 })), 403, "owner_required");
  });

  it("lock, archive and delete follow the rules", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member);
    const childId = await makePage(p, p.member2, { parent_id: pageId });
    expectRejected(
      await p.run(p.member2, op("page", "update", pageId, { is_locked: 1 })),
      403,
      "owner_or_admin_required"
    );
    expectCommitted(await p.run(p.member, op("page", "update", pageId, { is_locked: 1 })));
    expectRejected(await p.run(p.member2, op("page", "update", pageId, { name: "x" })), 400, "page_locked");
    expectCommitted(await p.run(p.member, op("page", "update", pageId, { is_locked: 0 })));
    expectRejected(await p.run(p.member, op("page", "delete", pageId, {})), 400, "archive_first");
    expectCommitted(await p.run(p.member, op("page", "update", pageId, { archived_at: 1 })));
    expectRejected(await p.run(p.member2, op("page", "delete", pageId, {})), 403, "owner_or_admin_required");
    expectCommitted(await p.run(p.member, op("page", "delete", pageId, {})));
    expect(await p.sql("SELECT parent_id FROM pages WHERE id = ?", childId)).toEqual([{ parent_id: null }]);
  });

  it("merges saved documents, so a stale save keeps the other person's edits", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member);
    expect(await load(p, p.member, pageId)).toMatchObject({ status: 200, canEdit: "1", bytes: new Uint8Array() });

    // Two people start from the same empty doc and save separately.
    const alice = new Y.Doc();
    alice.getText("t").insert(0, "alice ");
    const bob = new Y.Doc();
    bob.getText("t").insert(0, "bob ");
    expect((await save(p, p.member, pageId, Y.encodeStateAsUpdate(alice), "<p>alice</p>")).status).toBe(200);
    expect((await save(p, p.member2, pageId, Y.encodeStateAsUpdate(bob), "<p>bob</p>")).status).toBe(200);

    const merged = new Y.Doc();
    Y.applyUpdate(merged, (await load(p, p.member, pageId)).bytes);
    expect(merged.getText("t").toString()).toContain("alice");
    expect(merged.getText("t").toString()).toContain("bob");
    expect(await p.sql("SELECT description_html FROM pages WHERE id = ?", pageId)).toEqual([
      { description_html: "<p>bob</p>" },
    ]);
  });

  it("refuses saves from guests, on locked docs and of broken documents; hides private docs", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member);
    const privateId = await makePage(p, p.member, { access: 1 });
    const update = Y.encodeStateAsUpdate(new Y.Doc());
    expect((await load(p, p.member2, privateId)).status).toBe(404);
    expect((await save(p, p.member2, privateId, update)).status).toBe(404);
    expect((await save(p, p.member, pageId, new Uint8Array([255, 255, 255, 255]))).body).toMatchObject({
      error: "invalid_document",
    });
    expectCommitted(await p.run(p.member, op("page", "update", pageId, { is_locked: 1 })));
    expect(await save(p, p.member2, pageId, update)).toMatchObject({ status: 403, body: { error: "page_read_only" } });
    expect((await load(p, p.member2, pageId)).canEdit).toBe("0");
  });

  it("drops the documents of deleted pages", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member);
    const doc = new Y.Doc();
    doc.getText("t").insert(0, "gone soon");
    expect((await save(p, p.member, pageId, Y.encodeStateAsUpdate(doc))).status).toBe(200);
    expectCommitted(await p.run(p.member, op("page", "update", pageId, { archived_at: 1 })));
    expectCommitted(await p.run(p.member, op("page", "delete", pageId, {})));
    await runInDurableObject(p.stub, (_instance, state) => dropOrphanContents(state.storage.sql));
    expect(await p.sql("SELECT page_id FROM page_contents")).toEqual([]);
    expect(await p.sql("SELECT page_id FROM page_versions")).toEqual([]);
  });

  it("stores version history every N minutes, lists versions, and allows members to restore", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member);

    // Initial save creates version 1
    const doc1 = docOf("codeBlock", "Version 1");
    expect((await save(p, p.member, pageId, Y.encodeStateAsUpdate(doc1), "<p>Version 1</p>")).status).toBe(200);

    const versionsPath = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/pages/${pageId}/versions`;
    const vList1 = await callJson(versionsPath, { token: p.member.token });
    expect(vList1.status).toBe(200);
    expect(vList1.body).toHaveLength(1);
    const v1Id = (vList1.body as unknown as Array<{ id: string }>)[0].id;

    // A quick edit within 5 minutes doesn't add another version
    const doc2 = docOf("paragraph", "Version 2 quick");
    expect((await save(p, p.member, pageId, Y.encodeStateAsUpdate(doc2), "<p>Version 2 quick</p>")).status).toBe(200);

    const vList2 = await callJson(versionsPath, { token: p.member.token });
    expect(vList2.body).toHaveLength(1);

    // After advancing time, a new version is created
    await runInDurableObject(p.stub, (_instance, state) => {
      state.storage.sql.exec("UPDATE page_versions SET created_at = created_at - 400 WHERE id = ?", v1Id);
    });

    const doc3 = docOf("paragraph", "Version 3 later");
    expect((await save(p, p.member, pageId, Y.encodeStateAsUpdate(doc3), "<p>Version 3 later</p>")).status).toBe(200);

    const vList3 = await callJson(versionsPath, { token: p.member.token });
    expect(vList3.body).toHaveLength(2);

    // Fetch version details
    const v1Detail = await callJson(`${versionsPath}/${v1Id}`, { token: p.member.token });
    expect(v1Detail.status).toBe(200);
    expect(v1Detail.body).toMatchObject({ id: v1Id, description_html: "<p>Version 1</p>" });

    // Guest can see versions when guest_view_all_features is on, but cannot restore
    await p.run(p.admin, op("project", "update", p.projectId, { guest_view_all_features: 1 }));
    const guestList = await callJson(versionsPath, { token: p.guest.token });
    expect(guestList.status).toBe(200);

    const restoreUrl = `${versionsPath}/${v1Id}/restore`;
    const guestRestore = await callJson(restoreUrl, { method: "POST", token: p.guest.token });
    expect(guestRestore.status).toBe(403);

    // An edit too recent to have a version of its own, in an editor that stays open
    const open = new Y.Doc();
    Y.applyUpdate(open, (await load(p, p.member, pageId)).bytes);
    const newest = new Y.XmlElement("paragraph");
    newest.insert(0, [new Y.XmlText("Newest words")]);
    open.getXmlFragment("default").insert(0, [newest]);
    expect((await save(p, p.member, pageId, Y.encodeStateAsUpdate(open), "<p>Newest words</p>")).status).toBe(200);

    // Member restores version 1
    const restoreRes = await callJson(restoreUrl, { method: "POST", token: p.member.token });
    expect(restoreRes.status).toBe(200);

    // Exactly version 1 again, its block kind too, also once the open editor merges its own copy
    const loaded = await load(p, p.member, pageId);
    Y.applyUpdate(open, loaded.bytes);
    expect(open.getXmlFragment("default").toString()).toBe("<codeblock>Version 1</codeblock>");

    // What was there before is in the history
    const versions = (await callJson(versionsPath, { token: p.member.token })).body as unknown as {
      description_html: string;
    }[];
    expect(versions.map((version) => version.description_html)).toContain("<p>Newest words</p>");
    expect(await p.sql("SELECT description_html FROM pages WHERE id = ?", pageId)).toEqual([
      { description_html: "<p>Version 1</p>" },
    ]);
  });
});

describe("moving a doc to another project", () => {
  /** setupProject's Alpha, plus Beta made by member: member is admin of both, member2 is in Alpha only. */
  const withTarget = async () => {
    const p = await setupProject();
    const targetId = uuid();
    expectCommitted(await p.run(p.member, op("project", "create", targetId, { name: "Beta", identifier: "BET" })));
    const move = (actor: TTestUser, pageId: string, to = targetId) =>
      p.run(actor, op("page", "update", pageId, { project_id: to }));
    return { ...p, targetId, move };
  };

  it("moves a doc and its sub-docs with their document, history and favourites", async () => {
    const p = await withTarget();
    const root = await makePage(p, p.member);
    const child = await makePage(p, p.member, { parent_id: root });
    const doc = new Y.Doc();
    doc.getText("t").insert(0, "kept");
    expect((await save(p, p.member, root, Y.encodeStateAsUpdate(doc))).status).toBe(200);
    const favouriteId = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("favorite", "create", favouriteId, { entity_type: "page", entity_identifier: root, project_id: p.projectId })
      )
    );

    const result = expectCommitted(await p.move(p.member, root));

    expect(
      await p.sql(
        "SELECT id, project_id, parent_id FROM pages WHERE id IN (?, ?) ORDER BY parent_id IS NOT NULL",
        root,
        child
      )
    ).toEqual([
      { id: root, project_id: p.targetId, parent_id: null },
      { id: child, project_id: p.targetId, parent_id: root },
    ]);
    const after = new Y.Doc();
    Y.applyUpdate(after, (await load(p, p.member, root)).bytes);
    expect(after.getText("t").toString()).toBe("kept");
    expect(await p.sql("SELECT count(*) AS n FROM page_versions WHERE page_id = ?", root)).toEqual([{ n: 1 }]);
    expect(await p.sql("SELECT id, project_id FROM favorites WHERE entity_identifier = ?", root)).toEqual([
      { id: favouriteId, project_id: p.targetId },
    ]);
    // member2 is in Alpha only: told the docs are gone, and nothing of Beta.
    const forSourceOnly = result.ops.filter((o) => o.audience.has(p.member2.id)).map((o) => o.op);
    expect(forSourceOnly.filter((o) => o.type === "delete").map((o) => o.entityId)).toEqual([child, root]);
    expect(forSourceOnly.some((o) => o.projectId === p.targetId)).toBe(false);
    expect((await load(p, p.member2, root)).status).toBe(404);
  });

  it("needs the owner or an admin, a writer in the target, and owners who are in it", async () => {
    const p = await withTarget();
    const mine = await makePage(p, p.member);
    expectRejected(await p.move(p.member2, mine), 403, "owner_or_admin_required");
    expectRejected(await p.move(p.member, mine, p.projectId), 400, "move_same_project");
    expectRejected(await p.move(p.member, mine, uuid()), 404, "project_not_found");
    expectRejected(
      await p.run(p.member, op("page", "update", mine, { project_id: p.targetId, name: "Renamed" })),
      400,
      "invalid_field"
    );
    expectCommitted(await p.run(p.member, op("page", "update", mine, { is_locked: 1 })));
    expectRejected(await p.move(p.member, mine), 400, "page_locked");

    const theirs = await makePage(p, p.member2);
    // member2 owns it but cannot write in Beta; the admin can move it, but member2 would lose it.
    expectRejected(await p.move(p.member2, theirs), 403, "member_required");
    expectRejected(await p.move(p.member, theirs), 400, "owner_not_in_target");
    expect(await p.sql("SELECT DISTINCT project_id FROM pages")).toEqual([{ project_id: p.projectId }]);
  });
});

describe("sharing a private doc", () => {
  it("lets the owner share it to view or to edit, and takes it back", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member, { access: 1 });
    const share = (actor: TTestUser, sharedWith: Record<string, string>) =>
      p.run(actor, op("page", "update", pageId, { shared_with: JSON.stringify(sharedWith) }));
    const update = Y.encodeStateAsUpdate(new Y.Doc());
    const seen = async () => {
      const snapshot = await p.snapshot(p.member2);
      return snapshot.ok ? snapshot.value.entities.page.map((row) => row.id) : [];
    };
    expect((await load(p, p.member2, pageId)).status).toBe(404);

    // To view: member2 sees the doc in their copy and reads it, but changes nothing.
    const viewing = expectCommitted(await share(p.member, { [p.member2.id]: "view" }));
    expect(viewing.resync).toContain(p.member2.id);
    expect(await seen()).toContain(pageId);
    expect(await load(p, p.member2, pageId)).toMatchObject({ status: 200, canEdit: "0" });
    expect((await save(p, p.member2, pageId, update)).status).toBe(403);
    expectRejected(await p.run(p.member2, op("page", "update", pageId, { name: "Mine" })), 403, "page_read_only");

    // To edit: member2 writes the document and its title, but only the owner shares further.
    expectCommitted(await share(p.member, { [p.member2.id]: "edit" }));
    expect((await load(p, p.member2, pageId)).canEdit).toBe("1");
    expect((await save(p, p.member2, pageId, update)).status).toBe(200);
    expectCommitted(await p.run(p.member2, op("page", "update", pageId, { name: "Ours" })));
    expectRejected(await share(p.member2, { [p.member2.id]: "edit", [p.guest.id]: "view" }), 403, "owner_required");

    // Taken back: gone again.
    expectCommitted(await share(p.member, {}));
    expect(await seen()).not.toContain(pageId);
    expect((await load(p, p.member2, pageId)).status).toBe(404);
  });

  it("shares only with other members of the project, with a known access", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member, { access: 1 });
    const share = (sharedWith: Record<string, string>) =>
      p.run(p.member, op("page", "update", pageId, { shared_with: JSON.stringify(sharedWith) }));
    expectRejected(await share({ [p.outsider.id]: "view" }), 400, "invalid_field");
    expectRejected(await share({ [p.member.id]: "edit" }), 400, "invalid_field");
    expectRejected(await share({ [p.member2.id]: "own" }), 400, "invalid_field");
  });
});

describe("wiki addresses and links", () => {
  it("keeps a page's address unique in its project, and drops a clashing one when a doc moves", async () => {
    const p = await setupProject();
    const first = await makePage(p, p.member, { slug: "home" });
    expectRejected(
      await p.run(p.member, op("page", "create", uuid(), { project_id: p.projectId, name: "Two", slug: "home" })),
      409,
      "slug_taken"
    );
    expectRejected(await p.run(p.member, op("page", "update", first, { slug: "has space" })), 400, "invalid_field");

    const targetId = uuid();
    expectCommitted(await p.run(p.member, op("project", "create", targetId, { name: "Beta", identifier: "BET" })));
    expectCommitted(
      await p.run(p.member, op("page", "create", uuid(), { project_id: targetId, name: "Their home", slug: "home" }))
    );
    expectCommitted(await p.run(p.member, op("page", "update", first, { project_id: targetId })));
    expect(await p.sql("SELECT project_id, slug FROM pages WHERE id = ?", first)).toEqual([
      { project_id: targetId, slug: null },
    ]);
  });

  it("lets project admins keep the wiki links, with http(s) addresses only", async () => {
    const p = await setupProject();
    const link = (url: string) => ({ id: uuid(), title: "Docs", url, created_by: p.member.id, created_at: 1 });
    expectCommitted(
      await p.run(p.member, op("project", "update", p.projectId, { wiki_links: [link("https://example.com")] }))
    );
    expectRejected(
      await p.run(p.member, op("project", "update", p.projectId, { wiki_links: [link("javascript:alert(1)")] })),
      400,
      "invalid_field"
    );
    const [row] = await p.sql("SELECT wiki_links FROM projects WHERE id = ?", p.projectId);
    expect(JSON.parse(String(row!.wiki_links))).toMatchObject([{ title: "Docs", url: "https://example.com" }]);
  });

  it("adds empty addresses and links to existing docs and projects (workspace v39)", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member);
    const wiki = WORKSPACE_MIGRATIONS.find((m) => m.version === 39)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("ALTER TABLE pages DROP COLUMN slug");
      sql.exec("ALTER TABLE projects DROP COLUMN wiki_links");
      state.storage.transactionSync(() => wiki.up(sql));
      expect(sql.exec("SELECT slug FROM pages WHERE id = ?", pageId).toArray()).toEqual([{ slug: null }]);
      expect(sql.exec("SELECT DISTINCT wiki_links FROM projects").toArray()).toEqual([{ wiki_links: "[]" }]);
    });
  });
});

describe("standalone docs", () => {
  it("supports creating, editing, saving, favoriting and moving standalone docs to/from collections", async () => {
    const p = await setupProject();
    const standaloneId = uuid();
    expectCommitted(
      await p.run(p.member, op("page", "create", standaloneId, { project_id: null, name: "Scratchpad" }))
    );
    expectRejected(
      await p.run(p.guest, op("page", "create", uuid(), { project_id: null, name: "Guest doc" })),
      403,
      "member_required"
    );

    const doc = new Y.Doc();
    doc.getText("t").insert(0, "standalone body");
    expect((await save(p, p.member, standaloneId, Y.encodeStateAsUpdate(doc), "<p>standalone body</p>")).status).toBe(
      200
    );
    expect((await load(p, p.member2, standaloneId)).canEdit).toBe("1");
    expect((await load(p, p.guest, standaloneId)).status).toBe(404);

    // Standalone favorite (project_id = null).
    const favId = uuid();
    expectCommitted(
      await p.run(p.member, op("favorite", "create", favId, { entity_type: "page", entity_identifier: standaloneId }))
    );

    // Move standalone -> project, then project -> standalone.
    expectCommitted(await p.run(p.member, op("page", "update", standaloneId, { project_id: p.projectId })));
    expect(await p.sql("SELECT project_id FROM pages WHERE id = ?", standaloneId)).toEqual([
      { project_id: p.projectId },
    ]);
    expect(await p.sql("SELECT project_id FROM favorites WHERE id = ?", favId)).toEqual([{ project_id: p.projectId }]);

    expectCommitted(await p.run(p.member, op("page", "update", standaloneId, { project_id: null })));
    expect(await p.sql("SELECT project_id FROM pages WHERE id = ?", standaloneId)).toEqual([{ project_id: null }]);
    expect(await p.sql("SELECT project_id FROM favorites WHERE id = ?", favId)).toEqual([{ project_id: null }]);

    const after = new Y.Doc();
    Y.applyUpdate(after, (await load(p, p.member, standaloneId)).bytes);
    expect(after.getText("t").toString()).toBe("standalone body");
  });

  it("migrates pages and page_versions to nullable project_id (workspace v59)", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, p.member);
    const v59 = WORKSPACE_MIGRATIONS.find((m) => m.version === 59)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      state.storage.transactionSync(() => v59.up(sql));
      expect(sql.exec("SELECT project_id FROM pages WHERE id = ?", pageId).toArray()).toEqual([
        { project_id: p.projectId },
      ]);
      sql.exec(
        `INSERT INTO pages (id, project_id, name, access, owned_by, created_by, created_at, updated_at)
         VALUES ('solo-1', NULL, 'Solo', 0, ?, ?, 1, 1)`,
        p.member.id,
        p.member.id
      );
      expect(sql.exec("SELECT project_id FROM pages WHERE id = 'solo-1'").toArray()).toEqual([{ project_id: null }]);
    });
  });
});
