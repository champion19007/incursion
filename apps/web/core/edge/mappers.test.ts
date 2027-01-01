/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it, vi } from "vitest";
import { edgeAuthRedirect, edgePasswordAuth } from "./auth";
import { refreshPlan } from "./live-refresh";
import { toComment, toFields, toWorkItem, WORK_ITEM_FIELDS } from "./mappers";

describe("edge mappers", () => {
  it("turns stored rows into the UI's work items", () => {
    const item = toWorkItem({
      id: "w1",
      sequence_id: 4,
      name: "A",
      label_ids: '["l1","l2"]',
      assignee_ids: "not json",
      parent_id: null,
      created_at: 1_700_000_000,
      updated_at: 1_700_000_060,
      sort_order: 2,
      project_id: "p1",
      priority: "high",
      created_by: "u1",
    });
    expect(item).toMatchObject({
      label_ids: ["l1", "l2"],
      assignee_ids: [],
      created_at: "2023-11-14T22:13:20.000Z",
      updated_at: "2023-11-14T22:14:20.000Z",
      module_ids: [],
      cycle_id: null,
    });
  });

  it("maps request bodies to sync fields and names what edge cannot store", () => {
    const { fields, unsupported } = toFields(
      { name: "A", state_id: "", parent_id: "", estimate_point: "", target_date: "2026-01-02", is_draft: true },
      WORK_ITEM_FIELDS
    );
    expect(fields).toEqual({ name: "A", parent_id: null, estimate_point: null, target_date: "2026-01-02" });
    expect(unsupported).toEqual(["is_draft"]);
  });

  it("marks a comment as edited only when it changed after creation", () => {
    const row = {
      id: "c1",
      project_id: "p1",
      work_item_id: "w1",
      body_html: "<p>a <b>b</b></p>",
      created_by: "u1",
      created_at: 10,
      updated_at: 10,
    };
    expect(toComment(row, { workspaceId: "ws" })).toMatchObject({ edited_at: undefined, comment_stripped: "a b" });
    expect(toComment({ ...row, updated_at: 20 }, { workspaceId: "ws" }).edited_at).toBe("1970-01-01T00:00:20.000Z");
  });
});

describe("edge sign-in redirects", () => {
  it("goes to the next page only when it is on this site", () => {
    expect(edgeAuthRedirect("sign-in", "a@b.c", "/acme/projects", undefined)).toBe("/acme/projects");
    expect(edgeAuthRedirect("sign-in", "a@b.c", "//evil.example", undefined)).toBe("/");
    expect(edgeAuthRedirect("sign-in", "a@b.c", "https://evil.example", undefined)).toBe("/");
  });

  it("returns to the form with an error code it understands", () => {
    expect(edgeAuthRedirect("sign-in", "a@b.c", undefined, "invalid_credentials")).toBe(
      "/?error_code=5065&email=a%40b.c"
    );
    expect(edgeAuthRedirect("sign-up", "a@b.c", "/x", "email_taken")).toBe(
      "/sign-up?error_code=5030&email=a%40b.c&next_path=%2Fx"
    );
    expect(edgeAuthRedirect("sign-up", "a@b.c", undefined, "something_new")).toBe(
      "/sign-up?error_code=5035&email=a%40b.c"
    );
    // A second try after a mistake still joins the workspace.
    expect(edgeAuthRedirect("sign-up", "a@b.c", undefined, "weak_password", "inv-1")).toContain("&invitation_id=inv-1");
  });
});

describe("edge sign-in with a two-factor code", () => {
  const signIn = async (error: string | undefined, code?: string) => {
    const assign = vi.fn();
    const request = vi.fn(async (_url: string, _init: RequestInit) =>
      error ? Response.json({ error }, { status: 400 }) : Response.json({})
    );
    vi.stubGlobal("window", { location: { assign } });
    vi.stubGlobal("fetch", request);
    const returned = await edgePasswordAuth("sign-in", "a@b.c", "pw", "/acme", undefined, code);
    vi.unstubAllGlobals();
    return { returned, went: assign.mock.calls[0]?.[0], sent: JSON.parse(String(request.mock.calls[0]?.[1].body)) };
  };

  it("stays on the page to ask for a code, and after a refused one", async () => {
    expect(await signIn("two_factor_required")).toMatchObject({ returned: "two_factor_required", went: undefined });
    expect(await signIn("invalid_code", "123456")).toMatchObject({ returned: "invalid_code", went: undefined });
  });

  it("sends the code and goes on once it is right", async () => {
    const { returned, went, sent } = await signIn(undefined, "123456");
    expect([returned, went, sent.code]).toEqual([undefined, "/acme", "123456"]);
  });
});

describe("live refresh", () => {
  it("reloads only what changed", () => {
    expect(refreshPlan(["comment"])).toEqual({
      projects: false,
      members: false,
      states: false,
      labels: false,
      sections: false,
      workItems: false,
      comments: true,
      activity: false,
      relations: false,
      links: false,
      checklist: false,
      attachments: false,
      estimates: false,
      intake: false,
      cycles: false,
      modules: false,
      views: false,
      notifications: false,
      docs: false,
      goals: false,
      costs: false,
      portfolio: false,
      agile: false,
    });
    expect(refreshPlan(["agile_config"])).toMatchObject({ agile: true, goals: false });
    expect(refreshPlan(["goal"])).toMatchObject({ portfolio: true, goals: true });
    expect(refreshPlan(["checklist_item"])).toMatchObject({ checklist: true, workItems: false });
    expect(refreshPlan(["page"])).toMatchObject({ docs: true, workItems: false });
    expect(refreshPlan(["goal_metric"])).toMatchObject({ goals: true, costs: false });
    expect(refreshPlan(["expense"])).toMatchObject({ costs: true, workItems: false });
    expect(refreshPlan(["project_member"])).toMatchObject({ projects: true, members: true, workItems: false });
    // A renamed state or label shows on the work items that use it.
    expect(refreshPlan(["state"])).toMatchObject({ states: true, workItems: true });
    expect(refreshPlan(["section"])).toMatchObject({ sections: true, workItems: true });
  });
});
