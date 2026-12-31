// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The live docs socket, spoken the way the editor (@hocuspocus/provider) speaks it.

import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { AUTH, encode, MSG, Reader, SYNC } from "../src/workspace/collab";
import { ORIGIN, type TTestUser } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;
type TMessage = { doc: string; type: number; reader: Reader };

const open: WebSocket[] = [];
afterEach(() => open.splice(0).forEach((socket) => socket.close(1000, "done")));

/** A doc socket that queues decoded messages. */
const connectDoc = async (p: TProject, user: TTestUser) => {
  const response = await exports.default.fetch(
    new Request(`${ORIGIN}/collaboration?documentType=project_page&workspaceSlug=${p.workspace.slug}`, {
      headers: { upgrade: "websocket", origin: ORIGIN, authorization: `Bearer ${user.token}` },
    })
  );
  const socket = response.webSocket!;
  expect(response.status).toBe(101);
  socket.binaryType = "arraybuffer";
  socket.accept();
  open.push(socket);
  const queue: TMessage[] = [];
  socket.addEventListener("message", (event) => {
    const reader = new Reader(new Uint8Array(event.data as ArrayBuffer));
    queue.push({ doc: reader.string(), type: reader.uint(), reader });
  });
  return {
    send: (...parts: (number | string | Uint8Array)[]) => socket.send(encode(...parts)),
    next: async (type: number, timeoutMs = 2000) => {
      for (let waited = 0; waited < timeoutMs; waited += 10) {
        const index = queue.findIndex((m) => m.type === type);
        if (index >= 0) return queue.splice(index, 1)[0]!;
        // oxlint-disable-next-line no-await-in-loop -- polling until the message arrives
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error(`no message of type ${type}; queued ${queue.map((m) => m.type).join(",")}`);
    },
  };
};

/** Connects, authorises and runs the first sync, as the provider does on open. Returns the doc it received. */
const join = async (p: TProject, user: TTestUser, pageId: string) => {
  const client = await connectDoc(p, user);
  client.send(pageId, MSG.AUTH, AUTH.TOKEN, JSON.stringify({ id: user.id }));
  const auth = await client.next(MSG.AUTH);
  const authType = auth.reader.uint();
  const doc = new Y.Doc();
  if (authType === AUTH.AUTHENTICATED) {
    client.send(pageId, MSG.SYNC, SYNC.STEP1, Y.encodeStateVector(doc));
    const step2 = await client.next(MSG.SYNC);
    expect(step2.reader.uint()).toBe(SYNC.STEP2);
    Y.applyUpdate(doc, step2.reader.bytesField());
    // The server asks for what it lacks; answer as the provider does. Nothing new, so it is acknowledged.
    const step1 = await client.next(MSG.SYNC);
    expect(step1.reader.uint()).toBe(SYNC.STEP1);
    client.send(pageId, MSG.SYNC, SYNC.STEP2, Y.encodeStateAsUpdate(doc, step1.reader.bytesField()));
    expect((await client.next(MSG.SYNC_STATUS)).reader.uint()).toBe(1);
  }
  return { client, doc, authType, scope: auth.reader.string() };
};

const makePage = async (p: TProject, fields: Record<string, unknown> = {}) => {
  const pageId = uuid();
  expectCommitted(await p.run(p.member, op("page", "create", pageId, { project_id: p.projectId, ...fields })));
  return pageId;
};

describe("live docs socket", () => {
  it("opens a doc made with only a name under that name, once", async () => {
    const p = await setupProject();
    const pageId = await makePage(p, { name: "Launch <plan>" });
    const titleOf = (doc: Y.Doc) => doc.getXmlFragment("title").toString();
    const first = titleOf((await join(p, p.member, pageId)).doc);
    expect(first).toContain("Launch <plan>");
    expect(titleOf((await join(p, p.member2, pageId)).doc)).toBe(first);
  });

  it("relays an edit to the other editor, stores it, and gives it to whoever joins next", async () => {
    const p = await setupProject();
    const pageId = await makePage(p);
    const alice = await join(p, p.member, pageId);
    const bob = await join(p, p.member2, pageId);
    expect(alice.scope).toBe("read-write");

    const edit = new Y.Doc();
    edit.getText("t").insert(0, "hello from alice");
    alice.client.send(pageId, MSG.SYNC, SYNC.UPDATE, Y.encodeStateAsUpdate(edit));
    expect((await alice.client.next(MSG.SYNC_STATUS)).reader.uint()).toBe(1);

    const relayed = await bob.client.next(MSG.SYNC);
    expect(relayed.reader.uint()).toBe(SYNC.UPDATE);
    Y.applyUpdate(bob.doc, relayed.reader.bytesField());
    expect(bob.doc.getText("t").toString()).toBe("hello from alice");

    // A fresh socket, like reopening the doc.
    const later = await join(p, p.member2, pageId);
    expect(later.doc.getText("t").toString()).toBe("hello from alice");

    // The server updates pages.description_html from live edits on a debounce.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(await p.sql("SELECT description_html FROM pages WHERE id = ?", pageId)).toEqual([
      { description_html: "<p>hello from alice</p>" },
    ]);

    // Tiptap XML fragment content is converted to standard HTML preview.
    const tiptapDoc = new Y.Doc();
    const fragment = tiptapDoc.getXmlFragment("default");
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.insert(0, [new Y.XmlText("Rich live preview")]);
    fragment.insert(0, [paragraph]);
    alice.client.send(pageId, MSG.SYNC, SYNC.UPDATE, Y.encodeStateAsUpdate(tiptapDoc));
    expect((await alice.client.next(MSG.SYNC_STATUS)).reader.uint()).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(await p.sql("SELECT description_html FROM pages WHERE id = ?", pageId)).toEqual([
      { description_html: "<p>Rich live preview</p>" },
    ]);
  });

  it("keeps a doc saved without the socket when live edits follow", async () => {
    const p = await setupProject();
    const pageId = await makePage(p);
    const saved = new Y.Doc();
    saved.getText("t").insert(0, "saved offline. ");
    const binary = btoa(String.fromCharCode(...Y.encodeStateAsUpdate(saved)));
    const response = await exports.default.fetch(
      new Request(`${ORIGIN}/api/workspaces/${p.workspace.slug}/pages/${pageId}/content`, {
        method: "PUT",
        headers: { "content-type": "application/json", origin: ORIGIN, authorization: `Bearer ${p.member.token}` },
        body: JSON.stringify({ description_binary: binary, description_html: "<p>saved offline.</p>" }),
      })
    );
    expect(response.status).toBe(200);
    const alice = await join(p, p.member, pageId);
    expect(alice.doc.getText("t").toString()).toBe("saved offline. ");
    alice.doc.getText("t").insert(15, "then live.");
    alice.client.send(pageId, MSG.SYNC, SYNC.UPDATE, Y.encodeStateAsUpdate(alice.doc));
    expect((await alice.client.next(MSG.SYNC_STATUS)).reader.uint()).toBe(1);
    expect((await join(p, p.member2, pageId)).doc.getText("t").toString()).toBe("saved offline. then live.");
  });

  it("refuses a private doc to others and keeps guests read-only", async () => {
    const p = await setupProject();
    const privateId = await makePage(p, { access: 1 });
    expect((await join(p, p.member2, privateId)).authType).toBe(AUTH.PERMISSION_DENIED);

    expectCommitted(await p.run(p.admin, op("project", "update", p.projectId, { guest_view_all_features: true })));
    const pageId = await makePage(p);
    const guest = await join(p, p.guest, pageId);
    expect(guest.scope).toBe("readonly");
    const edit = new Y.Doc();
    edit.getText("t").insert(0, "not allowed");
    guest.client.send(pageId, MSG.SYNC, SYNC.UPDATE, Y.encodeStateAsUpdate(edit));
    expect((await guest.client.next(MSG.SYNC_STATUS)).reader.uint()).toBe(0);
    expect(await p.sql("SELECT page_id FROM page_contents")).toEqual([]);
  });

  it("relays cursors (awareness) to others on the same doc only", async () => {
    const p = await setupProject();
    const pageId = await makePage(p);
    const otherId = await makePage(p);
    const alice = await join(p, p.member, pageId);
    const bob = await join(p, p.member2, pageId);
    const carol = await join(p, p.member, otherId);
    expect(carol.scope).toBe("read-write");
    alice.client.send(pageId, MSG.AWARENESS, new Uint8Array([1, 2, 3]));
    expect([...(await bob.client.next(MSG.AWARENESS)).reader.bytesField()]).toEqual([1, 2, 3]);
    await expect(carol.client.next(MSG.AWARENESS, 300)).rejects.toThrow("no message");
  });
});
