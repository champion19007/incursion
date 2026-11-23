/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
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
