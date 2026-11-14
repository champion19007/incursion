// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Docs (pages): who sees and changes them, and how their document is stored and merged.

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { dropOrphanContents } from "../src/workspace/pages";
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

  it("lock, archive and delete follow Plane's rules", async () => {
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
  });
});
