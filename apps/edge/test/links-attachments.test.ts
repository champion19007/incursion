// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Work item links and attachments, and the file upload and open routes behind attachments.

import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import { ORIGIN, signup } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const upload = (slug: string, token: string, body: string, name: string, type = "text/plain") =>
  exports.default.fetch(
    new Request(`${ORIGIN}/api/workspaces/${slug}/files/upload?name=${encodeURIComponent(name)}`, {
      method: "PUT",
      body,
      headers: {
        authorization: `Bearer ${token}`,
        origin: ORIGIN,
        "content-type": type,
        "content-length": String(new TextEncoder().encode(body).length),
        "cf-connecting-ip": `test-${crypto.randomUUID()}`,
      },
    })
  );

const open = (slug: string, token: string, key: string) =>
  exports.default.fetch(
    new Request(`${ORIGIN}/api/workspaces/${slug}/files/open?key=${encodeURIComponent(key)}`, {
      headers: { authorization: `Bearer ${token}`, "cf-connecting-ip": `test-${crypto.randomUUID()}` },
    })
  );

describe("work item links", () => {
  it("accepts web addresses only, and lets an admin or whoever added a link change it", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const linkId = uuid();
    expectRejected(
      await p.run(
        p.member2,
        op("work_item_link", "create", uuid(), { work_item_id: itemId, url: "javascript:alert(1)" })
      ),
      400,
      "invalid_field"
    );
    expectCommitted(
      await p.run(
        p.member2,
        op("work_item_link", "create", linkId, { work_item_id: itemId, url: "https://example.com/spec", title: "Spec" })
      )
    );
    expectRejected(
      await p.run(p.guest, op("work_item_link", "update", linkId, { title: "Mine" })),
      404,
      "work_item_not_found"
    );
    expectCommitted(await p.run(p.member2, op("work_item_link", "update", linkId, { url: "https://example.com/v2" })));
    // member is the project's admin.
    expectCommitted(await p.run(p.member, op("work_item_link", "delete", linkId, {})));
    const activity = await p.sql(
      "SELECT verb, old_value, new_value FROM work_item_activities WHERE field = 'link' ORDER BY created_at, rowid"
    );
    expect(activity).toEqual([
      { verb: "created", old_value: "", new_value: "https://example.com/spec" },
      { verb: "updated", old_value: "https://example.com/spec", new_value: "https://example.com/v2" },
      { verb: "deleted", old_value: "https://example.com/v2", new_value: "" },
    ]);
  });
});

describe("work item attachments", () => {
  it("stores the file through the app, records it, serves it to members only, and goes with the work item", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const stored = await upload(p.workspace.slug, p.member.token, "hello attachment", "notes.txt");
    expect(stored.status).toBe(201);
    const { key } = (await stored.json()) as { key: string };
    expect(key).toMatch(new RegExp(`^ws/${p.workspace.id}/.+/notes\\.txt$`));

    // Not served until it is attached: then it follows the work item (tenant-boundaries.test.ts).
    expect((await open(p.workspace.slug, p.member2.token, key)).status).toBe(404);
    const stranger = await signup("stranger");
    expect((await open(p.workspace.slug, stranger.token, key)).status).toBe(403);

    const attachmentId = uuid();
    const record = { work_item_id: itemId, file_key: key, name: "notes.txt", size: 16, content_type: "text/plain" };
    expectRejected(
      await p.run(
        p.member,
        op("work_item_attachment", "create", uuid(), { ...record, file_key: "ws/other/x/notes.txt" })
      ),
      400,
      "invalid_field"
    );
    expectCommitted(await p.run(p.member, op("work_item_attachment", "create", attachmentId, record)));
    const opened = await open(p.workspace.slug, p.member2.token, key);
    expect(opened.status).toBe(200);
    expect(await opened.text()).toBe("hello attachment");
    expect(opened.headers.get("content-disposition")).toMatch(/^inline;/);
    expectRejected(
      await p.run(p.member, op("work_item_attachment", "update", attachmentId, { name: "x.txt" })),
      400,
      "invalid_field"
    );
    const snapshot = await p.snapshot(p.outsider);
    expect(snapshot.ok && snapshot.value.entities.work_item_attachment).toEqual([]);
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId, {})));
    expect(await p.sql("SELECT id FROM work_item_attachments")).toEqual([]);
  });

  it("cleans up orphaned files in R2 when an attachment, work item or project is deleted", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);

    const f1 = await upload(p.workspace.slug, p.member.token, "file 1", "f1.txt");
    const { key: key1 } = (await f1.json()) as { key: string };
    const att1 = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("work_item_attachment", "create", att1, {
          work_item_id: itemId,
          file_key: key1,
          name: "f1.txt",
          size: 6,
          content_type: "text/plain",
        })
      )
    );

    const f2 = await upload(p.workspace.slug, p.member.token, "file 2", "f2.txt");
    const { key: key2 } = (await f2.json()) as { key: string };
    const att2 = uuid();
    expectCommitted(
      await p.run(
        p.member,
        op("work_item_attachment", "create", att2, {
          work_item_id: itemId,
          file_key: key2,
          name: "f2.txt",
          size: 6,
          content_type: "text/plain",
        })
      )
    );

    expect((await open(p.workspace.slug, p.member.token, key1)).status).toBe(200);
    expect((await open(p.workspace.slug, p.member.token, key2)).status).toBe(200);

    // Delete attachment 1 directly
    expectCommitted(await p.run(p.member, op("work_item_attachment", "delete", att1, {})));

    // Cleanup deletes key1, leaves key2
    const deletedCount1 = await runInDurableObject(p.stub, (instance: WorkspaceDO) =>
      instance.cleanupOrphanAttachments(Date.now() + 1000)
    );
    expect(deletedCount1).toBe(1);
    expect((await open(p.workspace.slug, p.member.token, key1)).status).toBe(404);
    expect((await open(p.workspace.slug, p.member.token, key2)).status).toBe(200);

    // Delete work item (cascades to attachment 2)
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId, {})));

    // Cleanup deletes key2
    const deletedCount2 = await runInDurableObject(p.stub, (instance: WorkspaceDO) =>
      instance.cleanupOrphanAttachments(Date.now() + 1000)
    );
    expect(deletedCount2).toBe(1);
    expect((await open(p.workspace.slug, p.member.token, key2)).status).toBe(404);
  });

  it("refuses images as attachments, by type or by file name", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const stored = await upload(p.workspace.slug, p.member.token, "not really a picture", "photo.png", "image/png");
    const { key } = (await stored.json()) as { key: string };
    const record = { work_item_id: itemId, file_key: key, size: 20 };
    for (const image of [
      { name: "photo.png", content_type: "image/png" },
      { name: "photo.JPG", content_type: "application/octet-stream" },
      { name: "scan", content_type: "image/webp" },
    ]) {
      expectRejected(
        await p.run(p.member, op("work_item_attachment", "create", uuid(), { ...record, ...image })),
        400,
        "invalid_field"
      );
    }
    expectCommitted(
      await p.run(
        p.member,
        op("work_item_attachment", "create", uuid(), { ...record, name: "spec.pdf", content_type: "application/pdf" })
      )
    );
  });

  it("downloads anything that could run script, and refuses keys from another workspace", async () => {
    const p = await setupProject();
    const svg = await upload(p.workspace.slug, p.member.token, "<svg onload=alert(1)/>", "x.svg", "image/svg+xml");
    const { key } = (await svg.json()) as { key: string };
    const { itemId } = await p.createItem(p.member);
    expectCommitted(
      await p.run(
        p.member,
        op("work_item_attachment", "create", uuid(), {
          work_item_id: itemId,
          file_key: key,
          name: "x.svg",
          size: 22,
          content_type: "image/svg+xml",
        })
      )
    );
    const opened = await open(p.workspace.slug, p.member.token, key);
    expect(opened.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect((await open(p.workspace.slug, p.member.token, "ws/someone-else/x/secret.txt")).status).toBe(404);
  });
});
