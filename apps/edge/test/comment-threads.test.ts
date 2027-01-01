// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Threaded comment replies: same-work-item validation, notification to parent author, and cascade detach.

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { TSnapshot } from "@incursion/edge-sync";
import { workspaceStub } from "../src/auth/stub";
import { addMember, createWorkspace, signup } from "./helpers";

describe("threaded comment replies", () => {
  it("validates parent_id belongs to the same work item and notifies the parent comment author", async () => {
    const ana = await signup("ana");
    const bob = await signup("bob");
    const ws = await createWorkspace(ana);
    await addMember(ws.slug, ana, bob, 15);
    const stub = workspaceStub(env, ws.id);

    const projectId = crypto.randomUUID();
    const itemA = crypto.randomUUID();
    const itemB = crypto.randomUUID();
    const rootComment = crypto.randomUUID();

    await stub.submit(ana.id, {
      id: crypto.randomUUID(),
      clientId: "test",
      type: "create",
      entity: "project",
      entityId: projectId,
      fields: { name: "Chat", identifier: "CHT" },
      ts: Date.now(),
    });
    await stub.submit(ana.id, {
      id: crypto.randomUUID(),
      clientId: "test",
      type: "create",
      entity: "project_member",
      entityId: crypto.randomUUID(),
      fields: { project_id: projectId, user_id: bob.id, role: 15 },
      ts: Date.now(),
    });
    for (const [id, name] of [
      [itemA, "Item A"],
      [itemB, "Item B"],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop
      await stub.submit(ana.id, {
        id: crypto.randomUUID(),
        clientId: "test",
        type: "create",
        entity: "work_item",
        entityId: id,
        fields: { project_id: projectId, name },
        ts: Date.now(),
      });
    }

    const rootRes = await stub.submit(ana.id, {
      id: crypto.randomUUID(),
      clientId: "test",
      type: "create",
      entity: "comment",
      entityId: rootComment,
      fields: { work_item_id: itemA, body_html: "<p>Hello</p>" },
      ts: Date.now(),
    });
    expect(rootRes.kind).toBe("committed");

    // Cross-work-item parent_id must be rejected.
    const crossItemReply = await stub.submit(bob.id, {
      id: crypto.randomUUID(),
      clientId: "test",
      type: "create",
      entity: "comment",
      entityId: crypto.randomUUID(),
      fields: { work_item_id: itemB, body_html: "<p>Wrong item</p>", parent_id: rootComment },
      ts: Date.now(),
    });
    expect(crossItemReply).toMatchObject({ kind: "rejected", status: 400, field: "parent_id" });

    // Valid reply on itemA commits and notifies Ana (the parent comment author).
    const replyId = crypto.randomUUID();
    const validReply = await stub.submit(bob.id, {
      id: crypto.randomUUID(),
      clientId: "test",
      type: "create",
      entity: "comment",
      entityId: replyId,
      fields: { work_item_id: itemA, body_html: "<p>Good point</p>", parent_id: rootComment },
      ts: Date.now(),
    });
    expect(validReply.kind).toBe("committed");

    const anaSnap = await stub.snapshot(ana.id);
    expect(anaSnap.ok).toBe(true);
    const snapVal = (anaSnap as unknown as { ok: true; value: TSnapshot }).value;
    const replyComment = (snapVal.entities.comment ?? []).find((c) => c.id === replyId);
    expect(replyComment?.parent_id).toBe(rootComment);
    const replyNotification = (snapVal.entities.notification ?? []).find((n) => n.comment_id === replyId);
    expect(replyNotification).toBeDefined();
  });
});
