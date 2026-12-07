// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

// Saved views (Phase 3): Django's rules from view/base.py (IssueViewViewSet).

import { describe, expect, it } from "vitest";
import { connect } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

const withView = async (access: 0 | 1, by: "member2" | "guest" = "member2") => {
  const p = await setupProject();
  const viewId = uuid();
  expectCommitted(
    await p.run(
      p[by],
      op("view", "create", viewId, {
        project_id: p.projectId,
        name: "My bugs",
        access,
        rich_filters: { and: [{ priority__in: "urgent" }] },
        display_filters: { layout: "list" },
      })
    )
  );
  return { ...p, viewId };
};

const visibleTo = async (p: Awaited<ReturnType<typeof setupProject>>, user: Parameters<typeof p.snapshot>[0]) => {
  const snapshot = await p.snapshot(user);
  if (!snapshot.ok) throw new Error("snapshot failed");
  return (snapshot.value.entities.view ?? []).map((view) => view.id);
};

describe("saved views", () => {
  it("any project member saves a view; outsiders cannot", async () => {
    const p = await withView(1, "guest");
    expect(await visibleTo(p, p.guest)).toEqual([p.viewId]);
    expectRejected(
      await p.run(p.outsider, op("view", "create", uuid(), { project_id: p.projectId, name: "X" })),
      403,
      "project_member_required"
    );
  });

  it("stores the filters as given", async () => {
    const p = await withView(1);
    const [row] = await p.sql("SELECT rich_filters, display_filters FROM views WHERE id = ?", p.viewId);
    expect(JSON.parse(String(row!.rich_filters))).toEqual({ and: [{ priority__in: "urgent" }] });
    expect(JSON.parse(String(row!.display_filters))).toEqual({ layout: "list" });
  });

  it("a public view is seen by project members, but not by guests without view-all", async () => {
    const p = await withView(1);
    expect(await visibleTo(p, p.member)).toEqual([p.viewId]);
    expect(await visibleTo(p, p.guest)).toEqual([]);
    expect(await visibleTo(p, p.outsider)).toEqual([]);
    await p.run(p.member, op("project", "update", p.projectId, { guest_view_all_features: true }));
    expect(await visibleTo(p, p.guest)).toEqual([p.viewId]);
  });

  it("a private view is seen only by its owner, even by project admins", async () => {
    const p = await withView(0);
    expect(await visibleTo(p, p.member2)).toEqual([p.viewId]);
    expect(await visibleTo(p, p.member)).toEqual([]);
    expectRejected(await p.run(p.member, op("view", "delete", p.viewId)), 404, "view_not_found");
  });

  it("only the creator edits a view; a project admin or the creator deletes it", async () => {
    const p = await withView(1);
    expectRejected(await p.run(p.member, op("view", "update", p.viewId, { name: "Renamed" })), 403, "creator_required");
    expectCommitted(await p.run(p.member2, op("view", "update", p.viewId, { name: "Renamed" })));
    expectCommitted(await p.run(p.member, op("view", "delete", p.viewId)));
  });

  it("making a view private takes it away from others, live", async () => {
    const p = await withView(1);
    const { client } = await connect(p.workspace.slug, p.member);
    client!.send({ type: "hello", clientId: "admin-tab-0001" });
    await client!.next((m) => m.type === "welcome");
    expectCommitted(await p.run(p.member2, op("view", "update", p.viewId, { access: 0 })));
    // The others reload, and the view is no longer in what they may see.
    await client!.next((m) => m.type === "resync");
    expect(await visibleTo(p, p.member)).toEqual([]);
  });

  it("private views are not sent to others as they change", async () => {
    const p = await withView(0);
    const { client } = await connect(p.workspace.slug, p.member);
    client!.send({ type: "hello", clientId: "admin-tab-0002" });
    await client!.next((m) => m.type === "welcome");
    expectCommitted(await p.run(p.member2, op("view", "update", p.viewId, { name: "Still secret" })));
    // A public change right after arrives; the private one before it never does.
    const { itemId } = await p.createItem(p.member2);
    const message = await client!.next((m) => m.type === "ops");
    // The new work item (and its activity row); the private view's change is not among them.
    const sent = message.ops as { entity: string; entityId: string }[];
    expect(sent.filter((o) => o.entity !== "work_item_activity").map((o) => o.entityId)).toEqual([itemId]);
    expect(sent.some((o) => o.entityId === p.viewId)).toBe(false);
  });

  it("refuses filters that are not objects", async () => {
    const p = await setupProject();
    expectRejected(
      await p.run(p.member, op("view", "create", uuid(), { project_id: p.projectId, name: "Bad", rich_filters: "x" })),
      400,
      "invalid_field"
    );
  });
});
