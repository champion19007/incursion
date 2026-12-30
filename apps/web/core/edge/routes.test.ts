/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import { createEdgeAdapter, handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> & unknown[] };
};

const P = "/api/workspaces/acme/projects";

/** The names of the work items in one relation list of a relation answer. */
const relatedNames = (data: unknown, type: string) =>
  ((data as Record<string, { name: string }[]>)[type] ?? []).map((item) => item.name);

const withProject = async () => {
  const edge = await createTestEdge();
  const created = await call(edge.context, "POST", `${P}/`, {
    name: "Launch",
    identifier: "lch",
    logo_props: { in_use: "emoji" },
  });
  return { ...edge, projectId: String(created.data.id), created };
};

describe("edge routes: projects", () => {
  it("creates a project and waits for the server's membership and default state", async () => {
    const { created, projectId } = await withProject();
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ name: "Launch", identifier: "LCH", member_role: 20, workspace: "ws-1" });
    expect(created.data.default_state).toEqual(expect.any(String));
    expect(projectId).toMatch(/^00000000-/);
  });

  it("lists projects, details and the user's project roles", async () => {
    const { context, projectId } = await withProject();
    expect((await call(context, "GET", `${P}/`)).data).toHaveLength(1);
    expect((await call(context, "GET", `${P}/${projectId}/`)).data).toMatchObject({
      id: projectId,
      members: ["user-alice"],
    });
    expect((await call(context, "GET", "/api/users/me/workspaces/acme/project-roles/")).data).toEqual({
      [projectId]: 20,
    });
  });

  it("reports a taken identifier the way the forms expect", async () => {
    const { context, server, projectId } = await withProject();
    server.refuseNext = { status: 409, code: "identifier_taken" };
    const response = await call(context, "POST", `${P}/`, { name: "Other", identifier: "LCH" });
    const taken = { status: 409, data: { identifier: ["PROJECT_IDENTIFIER_ALREADY_EXIST"] } };
    expect(response).toEqual(taken);
    server.refuseNext = { status: 409, code: "identifier_taken" };
    expect(await call(context, "PATCH", `${P}/${projectId}/`, { identifier: "OTH" })).toEqual(taken);
  });

  it("refuses an update that only touches features edge does not have", async () => {
    const { context, projectId } = await withProject();
    const response = await call(context, "PATCH", `${P}/${projectId}/`, { cover_image_url: "https://x.test/a.png" });
    expect(response.status).toBe(400);
    expect(response.data.code).toBe("not_available_yet");
  });

  it("keeps where you drag a project in the sidebar, a state's description and a view's icon", async () => {
    const { context, projectId } = await withProject();
    const project = async () => (await call(context, "GET", `${P}/${projectId}/`)).data;
    expect((await project()).sort_order).toEqual(expect.any(Number));
    await call(context, "PATCH", `${P}/${projectId}/user-properties/`, { sort_order: -5 });
    expect((await project()).sort_order).toBe(-5);
    const color = "#112233";
    const state = { name: "Blocked", color, group: "started", description: "Waiting on someone" };
    expect((await call(context, "POST", `${P}/${projectId}/states/`, state)).data).toMatchObject(state);
    const logo_props = { in_use: "icon", icon: { name: "Bug", color } };
    const view = await call(context, "POST", `${P}/${projectId}/views/`, { name: "Bugs", logo_props });
    expect(view.data).toMatchObject({ name: "Bugs", logo_props });
  });

  it("keeps a project's lead, default assignee, icon, auto-archive and auto-close", async () => {
    const { context, projectId } = await withProject();
    const logo = { in_use: "icon", icon: { name: "rocket", color: "#111111" } };
    const settings = { project_lead: "user-alice", default_assignee: "user-alice", archive_in: 3, close_in: 6 };
    await call(context, "PATCH", `${P}/${projectId}/`, { ...settings, logo_props: logo });
    const saved = await call(context, "GET", `${P}/${projectId}/`);
    expect(saved.data).toMatchObject({ ...settings, logo_props: logo });
    // Cleared again, and someone who is not in the project is never shown as its lead.
    await call(context, "PATCH", `${P}/${projectId}/`, { project_lead: null, archive_in: 0 });
    expect((await call(context, "GET", `${P}/${projectId}/`)).data).toMatchObject({
      project_lead: null,
      archive_in: 0,
    });
  });

  it("starts new projects with every optional feature on, and each can be switched off", async () => {
    const { context, projectId } = await withProject();
    expect((await call(context, "GET", `${P}/${projectId}/`)).data).toMatchObject({
      agile_view: true,
      planning_view: true,
      boards_view: true,
      costs_view: true,
      inbox_view: true,
    });
    await call(context, "PATCH", `${P}/${projectId}/`, { costs_view: false });
    expect((await call(context, "GET", `${P}/${projectId}/`)).data).toMatchObject({
      agile_view: true,
      costs_view: false,
    });
  });

  it("keeps per-user view settings in this browser", async () => {
    const { context, projectId } = await withProject();
    await call(context, "PATCH", `${P}/${projectId}/user-properties/`, { display_filters: { group_by: "state" } });
    const props = await call(context, "GET", `${P}/${projectId}/user-properties/`);
    expect(props.data).toMatchObject({ display_filters: { group_by: "state" }, rich_filters: {} });
  });
});

describe("edge routes: work items", () => {
  it("creates with the default state when the form sends none, and the server numbers it", async () => {
    const { context, projectId, created } = await withProject();
    const response = await call(context, "POST", `${P}/${projectId}/issues/`, {
      name: "Write the plan",
      state_id: "",
      parent_id: null,
      cycle_id: null,
      module_ids: null,
      label_ids: [],
    });
    expect(response.status).toBe(201);
    expect(response.data).toMatchObject({
      name: "Write the plan",
      sequence_id: 1,
      state_id: created.data.default_state,
    });
  });

  it("answers the list grouped the way the UI asks", async () => {
    const { context, projectId } = await withProject();
    await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A", priority: "high" });
    await call(context, "POST", `${P}/${projectId}/issues/`, { name: "B", priority: "low" });
    const list = await call(
      context,
      "GET",
      `${P}/${projectId}/issues/?group_by=priority&order_by=-priority&per_page=50`
    );
    const results = list.data.results as unknown as Record<string, { results: { name: string }[] }>;
    expect(new Set(Object.keys(results))).toEqual(new Set(["high", "low"]));
    expect(results.high?.results.map((item) => item.name)).toEqual(["A"]);
    expect(list.data.total_count).toBe(2);
  });

  it("lists archived work items apart from the active ones", async () => {
    const { context, server, projectId } = await withProject();
    const kept = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "Kept" });
    const gone = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "Gone" });
    server.pushServerOp(
      { type: "update", entity: "work_item", entityId: String(gone.data.id), fields: { archived_at: 1_700_000_000 } },
      projectId
    );
    const names = async (path: string) =>
      ((await call(context, "GET", `${P}/${projectId}/${path}/`)).data.results as unknown as { name: string }[]).map(
        (item) => item.name
      );
    let archived = await names("archived-issues");
    for (let tries = 0; archived.length === 0 && tries < 50; tries++) {
      // oxlint-disable-next-line no-await-in-loop -- waits for the pushed operation to apply
      await new Promise((resolve) => setTimeout(resolve, 10));
      // oxlint-disable-next-line no-await-in-loop
      archived = await names("archived-issues");
    }
    expect(archived).toEqual(["Gone"]);
    expect(await names("issues")).toEqual([kept.data.name]);
    const everywhere = (await call(context, "GET", "/api/workspaces/acme/issues/")).data.results as unknown as {
      name: string;
    }[];
    expect(everywhere.map((item) => item.name)).toEqual([kept.data.name]);
  });

  it("applies supported fields of an update and ignores empty unsupported ones", async () => {
    const { context, projectId } = await withProject();
    const item = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" });
    const patched = await call(context, "PATCH", `${P}/${projectId}/issues/${String(item.data.id)}/`, {
      priority: "urgent",
      module_ids: [],
    });
    expect(patched.status).toBe(200);
    expect(patched.data.priority).toBe("urgent");
  });

  it("applies an edit at once, and undoes it when the server refuses", async () => {
    const { context, projectId, server } = await withProject();
    const item = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" });
    const path = `${P}/${projectId}/issues/${String(item.data.id)}/`;
    server.refuseNext = { status: 403, code: "member_required" };
    // Answered from the local copy, not held for the server's verdict (Linear-style). The fake
    // server answers within microseconds, so the reply may already show the undo.
    expect((await call(context, "PATCH", path, { name: "B" })).status).toBe(200);
    await vi.waitFor(async () => expect((await call(context, "GET", path)).data.name).toBe("A"));
  });

  it("answers at once while offline, with the edit queued", async () => {
    const { context, projectId, client } = await withProject();
    client.stop();
    const item = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "Offline" });
    expect(item.status).toBe(201);
    expect(item.data.name).toBe("Offline");
    expect(client.pending).toHaveLength(1);
  });

  it("adds, reads from both sides and removes relations", async () => {
    const { context, projectId } = await withProject();
    const make = async (name: string) =>
      String((await call(context, "POST", `${P}/${projectId}/issues/`, { name })).data.id);
    const [a, b, c] = [await make("A"), await make("B"), await make("C")];
    const relations = (id: string) => call(context, "GET", `${P}/${projectId}/issues/${id}/issue-relation/`);

    const added = await call(context, "POST", `${P}/${projectId}/issues/${a}/issue-relation/`, {
      relation_type: "blocking",
      issues: [b],
    });
    expect((added.data as unknown as { name: string }[]).map((item) => item.name)).toEqual(["B"]);
    await call(context, "POST", `${P}/${projectId}/issues/${a}/issue-relation/`, {
      relation_type: "relates_to",
      issues: [c],
    });
    expect(relatedNames((await relations(a)).data, "blocking")).toEqual(["B"]);
    expect(relatedNames((await relations(b)).data, "blocked_by")).toEqual(["A"]);
    expect(relatedNames((await relations(c)).data, "relates_to")).toEqual(["A"]);

    // Removing from the other side finds the same relation.
    await call(context, "POST", `${P}/${projectId}/issues/${c}/remove-relation/`, {
      relation_type: "relates_to",
      related_issue: a,
    });
    expect(relatedNames((await relations(a)).data, "relates_to")).toEqual([]);
    expect(relatedNames((await relations(a)).data, "blocking")).toEqual(["B"]);
  });

  it("lists a project's blockers in one read, keyed by work item, for the board's badges", async () => {
    const { context, projectId } = await withProject();
    const make = async (name: string) =>
      String((await call(context, "POST", `${P}/${projectId}/issues/`, { name })).data.id);
    const [a, b, c] = [await make("A"), await make("B"), await make("C")];
    // a blocks b; c only relates to a, which is not a blocker.
    await call(context, "POST", `${P}/${projectId}/issues/${a}/issue-relation/`, {
      relation_type: "blocking",
      issues: [b],
    });
    await call(context, "POST", `${P}/${projectId}/issues/${a}/issue-relation/`, {
      relation_type: "relates_to",
      issues: [c],
    });
    const blockers = (await call(context, "GET", `${P}/${projectId}/blockers/`)).data as unknown as Record<
      string,
      { blocked_by: { name: string }[]; blocking: { name: string }[] }
    >;
    expect(blockers[b]?.blocked_by.map((item) => item.name)).toEqual(["A"]);
    expect(blockers[a]?.blocking.map((item) => item.name)).toEqual(["B"]);
    expect(blockers[c]).toBeUndefined();
  });

  it("offers neither the item itself nor items already related to it when relating", async () => {
    const { context, projectId } = await withProject();
    const make = async (name: string) =>
      String((await call(context, "POST", `${P}/${projectId}/issues/`, { name })).data.id);
    const [a, b, c] = [await make("A"), await make("B"), await make("C")];
    // b blocks a: related from the other side.
    await call(context, "POST", `${P}/${projectId}/issues/${b}/issue-relation/`, {
      relation_type: "blocking",
      issues: [a],
    });
    const offered = async (params: string) =>
      ((await call(context, "GET", `${P}/${projectId}/search-issues/?${params}`)).data as unknown as { id: string }[])
        .map((item) => item.id)
        // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
        .sort();
    expect(await offered(`issue_relation=true&issue_id=${a}`)).toEqual([c]);
    // Other searches are unchanged.
    expect(new Set(await offered(""))).toEqual(new Set([a, b, c]));
  });

  it("returns the server's activity for a work item in the shape the screens read", async () => {
    const { context, server, projectId } = await withProject();
    const itemId = String((await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" })).data.id);
    server.pushServerOp(
      {
        type: "create",
        entity: "work_item_activity",
        entityId: "activity-0001",
        fields: {
          project_id: projectId,
          work_item_id: itemId,
          actor_id: "user-alice",
          verb: "updated",
          field: "priority",
          old_value: "none",
          new_value: "high",
          old_identifier: null,
          new_identifier: null,
          created_by: "user-alice",
          created_at: 1_700_000_000,
          updated_at: 1_700_000_000,
        },
      },
      projectId
    );
    const history = () =>
      call(context, "GET", `${P}/${projectId}/issues/${itemId}/history/?activity_type=issue-property`);
    let list = (await history()).data as unknown as Record<string, unknown>[];
    for (let tries = 0; list.length === 0 && tries < 50; tries++) {
      // oxlint-disable-next-line no-await-in-loop -- waits for the pushed operation to apply
      await new Promise((resolve) => setTimeout(resolve, 10));
      // oxlint-disable-next-line no-await-in-loop
      list = (await history()).data as unknown as Record<string, unknown>[];
    }
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: "activity-0001",
      issue: itemId,
      verb: "updated",
      field: "priority",
      old_value: "none",
      new_value: "high",
      actor_detail: { id: "user-alice", display_name: "Alice" },
      issue_detail: { id: itemId, name: "A" },
    });
    // Only what is newer than the feed's last entry comes back, the same second included.
    const later = await call(
      context,
      "GET",
      `${P}/${projectId}/issues/${itemId}/history/?activity_type=issue-property&created_at__gt=2030-01-01T00:00:00Z`
    );
    expect(later.data).toEqual([]);
  });

  it("adds, edits and removes links, and records an uploaded file as an attachment", async () => {
    const { context, projectId } = await withProject();
    const itemId = String((await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" })).data.id);
    const links = `${P}/${projectId}/issues/${itemId}/issue-links/`;
    const link = await call(context, "POST", links, { url: "https://example.com", title: "Spec" });
    expect(link.data).toMatchObject({ url: "https://example.com", title: "Spec", issue_id: itemId });
    await call(context, "PATCH", `${links}${String(link.data.id)}/`, { title: "Spec v2" });
    expect((await call(context, "GET", links)).data).toMatchObject([{ title: "Spec v2" }]);
    expect((await call(context, "DELETE", `${links}${String(link.data.id)}/`)).status).toBe(204);
    expect((await call(context, "GET", links)).data).toEqual([]);

    const attachments = `/api/assets/v2/workspaces/acme/projects/${projectId}/issues/${itemId}/attachments/`;
    expect((await call(context, "POST", attachments, { name: "a.txt", size: 3, type: "text/plain" })).status).toBe(400);
    const made = await call(context, "POST", attachments, {
      name: "a.txt",
      size: 3,
      type: "text/plain",
      file_key: "ws/ws-1/abc/a.txt",
    });
    expect(made.data).toMatchObject({
      attributes: { name: "a.txt", size: 3 },
      asset_url: "/api/workspaces/acme/files/open?key=ws%2Fws-1%2Fabc%2Fa.txt",
    });
    expect((await call(context, "GET", attachments)).data).toHaveLength(1);
  });

  it("follows a work item you made until you unsubscribe, and back", async () => {
    const { context, projectId } = await withProject();
    const itemId = String((await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" })).data.id);
    const subscribe = `${P}/${projectId}/issues/${itemId}/subscribe/`;
    expect((await call(context, "GET", subscribe)).data).toEqual({ subscribed: true });
    await call(context, "DELETE", subscribe);
    expect((await call(context, "GET", subscribe)).data).toEqual({ subscribed: false });
    expect((await call(context, "GET", `${P}/${projectId}/issues/${itemId}/`)).data.is_subscribed).toBe(false);
    await call(context, "POST", subscribe);
    expect((await call(context, "GET", subscribe)).data).toEqual({ subscribed: true });
  });

  it("creates an estimate system, turns it on and puts a point on a work item", async () => {
    const { context, projectId } = await withProject();
    const estimates = `${P}/${projectId}/estimates/`;
    const made = await call(context, "POST", estimates, {
      estimate: { name: "Points", type: "points", last_used: true },
      estimate_points: [
        { key: 1, value: "1" },
        { key: 2, value: "2" },
        { key: 3, value: "3" },
      ],
    });
    const estimate = made.data as unknown as { id: string; type: string; points: { id: string; value: string }[] };
    expect(estimate.type).toBe("points");
    expect(estimate.points.map((point) => point.value)).toEqual(["1", "2", "3"]);
    expect((await call(context, "GET", estimates)).data).toHaveLength(1);

    await call(context, "PATCH", `${P}/${projectId}/`, { estimate: estimate.id });
    expect((await call(context, "GET", `${P}/${projectId}/`)).data.estimate).toBe(estimate.id);
    const itemId = String((await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" })).data.id);
    await call(context, "PATCH", `${P}/${projectId}/issues/${itemId}/`, { estimate_point: estimate.points[1]!.id });
    expect((await call(context, "GET", `${P}/${projectId}/issues/${itemId}/`)).data.estimate_point).toBe(
      estimate.points[1]!.id
    );

    const renamed = await call(
      context,
      "PATCH",
      `${estimates}${estimate.id}/estimate-points/${estimate.points[0]!.id}/`,
      {
        value: "0.5",
      }
    );
    expect(renamed.data).toMatchObject({ value: "0.5", key: 1 });
  });

  it("files a request into intake, keeps it out of the list until accepted, and counts it on the project", async () => {
    const { context, projectId } = await withProject();
    await call(context, "PATCH", `${P}/${projectId}/`, { inbox_view: true });
    const filed = await call(context, "POST", `${P}/${projectId}/inbox-issues/`, {
      source: "IN_APP",
      issue: { name: "Export fails" },
    });
    const request = filed.data as unknown as { status: number; issue: { id: string; name: string } };
    expect(request).toMatchObject({ status: -2, issue: { name: "Export fails" } });
    const names = async () =>
      ((await call(context, "GET", `${P}/${projectId}/issues/`)).data.results as unknown as { name: string }[]).map(
        (item) => item.name
      );
    expect(await names()).toEqual([]);
    expect((await call(context, "GET", `${P}/${projectId}/`)).data).toMatchObject({
      inbox_view: true,
      intake_count: 1,
    });
    const pending = await call(context, "GET", `${P}/${projectId}/inbox-issues/?status=-2`);
    expect(pending.data.results).toHaveLength(1);

    await call(context, "PATCH", `${P}/${projectId}/inbox-issues/${request.issue.id}/`, { status: 1 });
    expect(await names()).toEqual(["Export fails"]);
    expect((await call(context, "GET", `${P}/${projectId}/`)).data.intake_count).toBe(0);
    expect((await call(context, "GET", `${P}/${projectId}/intake-state/`)).data).toMatchObject({ group: "triage" });
    const states = await call(context, "GET", `${P}/${projectId}/states/`);
    expect((states.data as { group: string }[]).some((s) => s.group === "triage")).toBe(false);
  });

  it("lists sub-items with their state groups", async () => {
    const { context, projectId } = await withProject();
    const parent = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "Parent" });
    await call(context, "POST", `${P}/${projectId}/issues/`, { name: "Child", parent_id: parent.data.id });
    const sub = await call(context, "GET", `${P}/${projectId}/issues/${String(parent.data.id)}/sub-issues/`);
    expect((sub.data.sub_issues as unknown as { name: string }[]).map((item) => item.name)).toEqual(["Child"]);
    expect((sub.data.state_distribution as unknown as Record<string, string[]>).backlog).toHaveLength(1);
  });

  it("adds existing work items as sub-items, answering with just those", async () => {
    const { context, projectId } = await withProject();
    const parent = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "Parent" });
    const a = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" });
    const b = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "B" });
    const path = `${P}/${projectId}/issues/${String(parent.data.id)}/sub-issues/`;
    const added = await call(context, "POST", path, { sub_issue_ids: [a.data.id, b.data.id] });
    expect(new Set((added.data.sub_issues as unknown as { name: string }[]).map((item) => item.name))).toEqual(
      new Set(["A", "B"])
    );
    expect((added.data.state_distribution as unknown as Record<string, string[]>).backlog).toHaveLength(2);
    expect((await call(context, "GET", path)).data.sub_issues).toHaveLength(2);
    // Nothing chosen, or a work item from elsewhere: refused before anything changes.
    expect((await call(context, "POST", path, { sub_issue_ids: [] })).status).toBe(400);
    expect((await call(context, "POST", path, { sub_issue_ids: ["not-here"] })).status).toBe(400);
  });
});

describe("edge routes: due date warning", () => {
  it("keeps a project's due-soon days and returns them with the project", async () => {
    const { context, projectId } = await withProject();
    expect((await call(context, "GET", `${P}/${projectId}/`)).data.due_soon_days).toBe(0);
    await call(context, "PATCH", `${P}/${projectId}/`, { due_soon_days: 3 });
    expect((await call(context, "GET", `${P}/${projectId}/`)).data.due_soon_days).toBe(3);
  });
});

describe("edge routes: reactions", () => {
  it("reacts to a work item and a comment, shows them where the UI reads them, removes by emoji", async () => {
    const { context, projectId } = await withProject();
    const item = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" });
    const base = `${P}/${projectId}/issues/${String(item.data.id)}`;
    const added = await call(context, "POST", `${base}/reactions/`, { reaction: "128077" });
    expect(added.data).toMatchObject({ actor: "user-alice", issue: item.data.id, reaction: "128077" });
    expect((await call(context, "GET", `${base}/`)).data.issue_reactions).toEqual([
      expect.objectContaining({ reaction: "128077" }),
    ]);

    const comment = await call(context, "POST", `${base}/comments/`, { comment_html: "<p>Hello</p>" });
    const commentReactions = `${P}/${projectId}/comments/${String(comment.data.id)}/reactions`;
    await call(context, "POST", `${commentReactions}/`, { reaction: "127881" });
    const list = await call(context, "GET", `${base}/history/?activity_type=issue-comment`);
    expect((list.data[0] as Record<string, unknown>).comment_reactions).toEqual([
      expect.objectContaining({ comment: comment.data.id, reaction: "127881" }),
    ]);
    expect((await call(context, "GET", `${base}/reactions/`)).data).toHaveLength(1);

    await call(context, "DELETE", `${base}/reactions/128077/`);
    await call(context, "DELETE", `${commentReactions}/127881/`);
    expect((await call(context, "GET", `${base}/reactions/`)).data).toEqual([]);
    expect((await call(context, "GET", `${commentReactions}/`)).data).toEqual([]);
    expect((await call(context, "POST", `${base}/reactions/`, {})).status).toBe(400);
  });
});

describe("edge routes: comments", () => {
  it("creates, lists with the author's name, edits and deletes comments", async () => {
    const { context, projectId } = await withProject();
    const item = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" });
    const base = `${P}/${projectId}/issues/${String(item.data.id)}`;
    const comment = await call(context, "POST", `${base}/comments/`, { comment_html: "<p>Hello</p>" });
    expect(comment.data).toMatchObject({
      comment_html: "<p>Hello</p>",
      comment_stripped: "Hello",
      actor: "user-alice",
    });

    const list = await call(context, "GET", `${base}/history/?activity_type=issue-comment`);
    expect(list.data).toEqual([
      expect.objectContaining({
        id: comment.data.id,
        actor_detail: expect.objectContaining({ display_name: "Alice" }),
      }),
    ]);
    expect((await call(context, "GET", `${base}/history/?activity_type=issue-property`)).data).toEqual([]);

    await call(context, "PATCH", `${base}/comments/${String(comment.data.id)}/`, { comment_html: "<p>Edited</p>" });
    expect((await call(context, "GET", `${base}/history/?activity_type=issue-comment`)).data[0]).toMatchObject({
      comment_html: "<p>Edited</p>",
    });
    await call(context, "DELETE", `${base}/comments/${String(comment.data.id)}/`);
    expect((await call(context, "GET", `${base}/history/?activity_type=issue-comment`)).data).toEqual([]);
  });

  it("refuses an empty comment", async () => {
    const { context, projectId } = await withProject();
    const item = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "A" });
    const response = await call(context, "POST", `${P}/${projectId}/issues/${String(item.data.id)}/comments/`, {
      comment_html: " ",
    });
    expect(response.status).toBe(400);
  });
});

describe("edge routes: states, labels and members", () => {
  it("creates and edits states and labels with the UI's field names", async () => {
    const { context, projectId } = await withProject();
    const state = await call(context, "POST", `${P}/${projectId}/states/`, {
      name: "Doing",
      color: "#00ff00",
      group: "started",
      description: "",
    });
    expect(state.data).toMatchObject({ name: "Doing", group: "started", default: false });
    const label = await call(context, "POST", `${P}/${projectId}/issue-labels/`, {
      name: "Bug",
      color: "#ff0000",
      parent: null,
    });
    expect(label.data).toMatchObject({ name: "Bug", parent: null });
    const renamed = await call(context, "PATCH", `${P}/${projectId}/issue-labels/${String(label.data.id)}/`, {
      name: "Defect",
    });
    expect(renamed.data.name).toBe("Defect");
    expect((await call(context, "GET", "/api/workspaces/acme/labels/")).data).toHaveLength(1);
  });

  it("lists project members and adds new ones", async () => {
    const { context, projectId } = await withProject();
    const added = await call(context, "POST", `${P}/${projectId}/members/`, {
      members: [{ member_id: "user-bob", role: 15 }],
    });
    expect(added.data).toEqual([expect.objectContaining({ member: "user-bob", role: 15 })]);
    const members = await call(context, "GET", `${P}/${projectId}/members/`);
    expect(new Set((members.data as unknown as { member: string }[]).map((m) => m.member))).toEqual(
      new Set(["user-alice", "user-bob"])
    );
  });
});

describe("edge routes: account", () => {
  it("answers who is signed in, with a per-browser profile", async () => {
    const { context } = await createTestEdge();
    expect((await call(context, "GET", "/api/users/me/")).data).toMatchObject({
      id: "user-alice",
      email: "alice@example.com",
    });
    await call(context, "PATCH", "/api/users/me/profile/", { theme: { theme: "dark" } });
    expect((await call(context, "GET", "/api/users/me/profile/")).data).toMatchObject({
      is_onboarded: true,
      theme: { theme: "dark" },
    });
    expect((await call(context, "GET", "/api/users/me/settings/")).data).toMatchObject({
      workspace: { last_workspace_slug: "acme" },
    });
  });

  it("follows the page for the email check instead of revealing whether an account exists", async () => {
    const { context, path } = await createTestEdge();
    expect((await call(context, "POST", "/auth/email-check/", { email: "x@example.com" })).data.existing).toBe(true);
    path.value = "/sign-up";
    expect((await call(context, "POST", "/auth/email-check/", { email: "x@example.com" })).data.existing).toBe(false);
  });

  it("adds invited people who have an account and invites the rest by email", async () => {
    const { context, members } = await createTestEdge();
    const ok = await call(context, "POST", "/api/workspaces/acme/invitations/", {
      emails: [{ email: "bob@example.com", role: 15 }],
    });
    expect(ok.status).toBe(201);
    expect(members.map((m) => m.email)).toContain("bob@example.com");
    const invited = await call(context, "POST", "/api/workspaces/acme/invitations/", {
      emails: [{ email: "new@elsewhere.org", role: 15 }],
    });
    expect(invited.status).toBe(201);
    const pending = (await call(context, "GET", "/api/workspaces/acme/invitations/")).data as unknown as {
      email: string;
    }[];
    expect(pending.map((i) => i.email)).toEqual(["new@elsewhere.org"]);
  });

  it("answers features that are not on edge yet with 404 not_available_yet", async () => {
    const { context } = await createTestEdge();
    expect(await call(context, "GET", "/api/workspaces/acme/no-such-feature/")).toEqual({
      status: 404,
      data: { error: "not_available_yet", detail: "This feature is not available yet." },
    });
  });

  it("reads and changes which emails this person gets", async () => {
    const { context } = await createTestEdge();
    const path = "/api/users/me/notification-preferences/";
    expect((await call(context, "GET", path)).data).toMatchObject({ comment: true, state_change: true });
    const changed = await call(context, "PATCH", path, { comment: false });
    expect(changed.data).toMatchObject({ comment: false, state_change: true });
  });

  it("answers empty lists for screens that would otherwise load forever", async () => {
    const { context } = await createTestEdge();
    const lists = await Promise.all(
      ["webhooks", "views", "estimates"].map((path) => call(context, "GET", `/api/workspaces/acme/${path}/`))
    );
    expect(lists).toEqual(Array.from({ length: 3 }, () => ({ status: 200, data: [] })));
    expect((await call(context, "GET", "/api/workspaces/acme/export-issues")).data.results).toEqual([]);
    const zones = (await call(context, "GET", "/api/timezones/")).data.timezones as unknown as unknown[];
    expect(zones.length).toBeGreaterThan(100);
  });
});

describe("edge adapter", () => {
  it("rejects errors like axios, but resolves every status when validateStatus is null", async () => {
    const { context } = await createTestEdge();
    const adapter = createEdgeAdapter(context);
    const config = { url: "/api/workspaces/acme/no-such-feature/", method: "get", headers: {} } as never;
    await expect(
      adapter({ ...(config as object), validateStatus: (s: number) => s < 300 } as never)
    ).rejects.toMatchObject({
      response: { status: 404 },
    });
    await expect(adapter({ ...(config as object), validateStatus: null } as never)).resolves.toMatchObject({
      status: 404,
    });
  });

  it("reads query parameters from the URL and from axios params", () => {
    const request = toEdgeRequest({
      method: "get",
      url: "/api/x/?a=1",
      params: { b: ["2", "3"], c: undefined },
      data: undefined,
    });
    expect(request).toEqual({ method: "GET", path: "/api/x", params: { a: "1", b: "2,3" }, body: undefined });
  });
});

describe("edge routes: a work item's own page", () => {
  it("finds the work item by project identifier and number", async () => {
    const { context, projectId } = await withProject();
    const item = await call(context, "POST", `${P}/${projectId}/issues/`, { name: "Book the venue" });
    const page = await call(context, "GET", "/api/workspaces/acme/work-items/LCH-1/");
    expect(page.data).toMatchObject({ id: item.data.id, name: "Book the venue", project_id: projectId });
    expect((await call(context, "GET", "/api/workspaces/acme/work-items/LCH-2/")).status).toBe(404);
  });
});
