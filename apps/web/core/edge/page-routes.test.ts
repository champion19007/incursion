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
  return { status, data: data as Record<string, unknown> & unknown[] };
};

describe("docs on edge", () => {
  it("lists every project's docs for the workspace Docs pages", async () => {
    const { context } = await createTestEdge();
    const docIn = async (name: string, identifier: string) => {
      const project = await call(context, "POST", "/api/workspaces/acme/projects/", { name, identifier });
      await call(context, "POST", `/api/workspaces/acme/projects/${String(project.data.id)}/pages/`, {
        name: `${name} spec`,
      });
    };
    await Promise.all([docIn("Launch", "LCH"), docIn("Ops", "OPS")]);
    const all = await call(context, "GET", "/api/workspaces/acme/pages/");
    expect(all.status).toBe(200);
    const names = all.data.map((page) => (page as { name: string }).name);
    expect(names).toHaveLength(2);
    expect(names).toEqual(expect.arrayContaining(["Launch spec", "Ops spec"]));
  });

  it("creates, favourites, locks, archives and deletes a doc", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    expect(project.data.page_view).toBe(true);
    const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;

    const page = await call(context, "POST", `${base}/pages/`, {
      name: "Spec",
      access: 1,
      logo_props: { in_use: "emoji" },
    });
    expect(page.data).toMatchObject({ name: "Spec", access: 1, owned_by: "user-alice", is_favorite: false });
    const pages = `${base}/pages/${String(page.data.id)}`;

    await call(context, "POST", `${base}/favorite-pages/${String(page.data.id)}/`);
    expect((await call(context, "GET", `${base}/favorite-pages/`)).data).toEqual([
      expect.objectContaining({ name: "Spec", is_favorite: true }),
    ]);

    await call(context, "POST", `${pages}/lock/`);
    expect((await call(context, "GET", `${pages}/`)).data.is_locked).toBe(true);
    await call(context, "DELETE", `${pages}/lock/`);

    const archived = await call(context, "POST", `${pages}/archive/`);
    expect(typeof archived.data.archived_at).toBe("string");
    expect((await call(context, "GET", `${base}/archived-pages/`)).data).toHaveLength(1);
    await call(context, "DELETE", `${pages}/`);
    expect((await call(context, "GET", `${base}/pages/`)).data).toEqual([]);
  });

  it("saves the document through the server and copies it with a duplicate", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
    const page = await call(context, "POST", `${base}/pages/`, { name: "Spec" });
    const pages = `${base}/pages/${String(page.data.id)}`;

    await call(context, "PATCH", `${pages}/description/`, {
      description_binary: btoa("\x01\x02\x03"),
      description_html: "<p>hi</p>",
    });
    const stored = (await call(context, "GET", `${pages}/description/`)).data as unknown as ArrayBuffer;
    expect([...new Uint8Array(stored)]).toEqual([1, 2, 3]);

    const copy = await call(context, "POST", `${pages}/duplicate/`);
    expect(copy.data.name).toBe("Spec (copy)");
    const copied = (await call(context, "GET", `${base}/pages/${String(copy.data.id)}/description/`))
      .data as unknown as ArrayBuffer;
    expect([...new Uint8Array(copied)]).toEqual([1, 2, 3]);

    const versions = (await call(context, "GET", `${pages}/versions/`)).data as unknown as Array<{ id: string }>;
    expect(versions).toHaveLength(1);
    const firstVersionId = versions[0].id;
    const versionDetail = await call(context, "GET", `${pages}/versions/${firstVersionId}/`);
    expect(versionDetail.data).toMatchObject({ id: firstVersionId, description_html: "<p>hi</p>" });

    await call(context, "PATCH", `${pages}/description/`, {
      description_binary: btoa("\x04\x05\x06"),
      description_html: "<p>updated</p>",
    });
    expect([
      ...new Uint8Array((await call(context, "GET", `${pages}/description/`)).data as unknown as ArrayBuffer),
    ]).toEqual([4, 5, 6]);

    await call(context, "POST", `${pages}/versions/${firstVersionId}/restore/`);
    expect([
      ...new Uint8Array((await call(context, "GET", `${pages}/description/`)).data as unknown as ArrayBuffer),
    ]).toEqual([1, 2, 3]);
  });

  it("keeps the document a page is created with, as a template sends it", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
    const page = await call(context, "POST", `${base}/pages/`, {
      name: "Meeting notes",
      description_binary: btoa(""),
      description_html: "<h2>Agenda</h2>",
    });
    const stored = (await call(context, "GET", `${base}/pages/${String(page.data.id)}/description/`))
      .data as unknown as ArrayBuffer;
    expect([...new Uint8Array(stored)]).toEqual([7, 8]);
  });

  it("moves a doc to another project, explaining a refusal", async () => {
    const { context, server } = await createTestEdge();
    const make = async (name: string, identifier: string) =>
      String((await call(context, "POST", "/api/workspaces/acme/projects/", { name, identifier })).data.id);
    const from = await make("Launch", "LCH");
    const to = await make("Ops", "OPS");
    const base = `/api/workspaces/acme/projects/${from}`;
    const page = await call(context, "POST", `${base}/pages/`, { name: "Spec" });
    const move = `${base}/pages/${String(page.data.id)}/move/`;

    server.refuseNext = { status: 400, code: "owner_not_in_target" };
    expect(await call(context, "POST", move, { new_project_id: to })).toMatchObject({
      status: 400,
      data: { detail: expect.stringContaining("not in that project") },
    });
    expect((await call(context, "POST", move, { new_project_id: to })).status).toBe(201);
    expect((await call(context, "GET", `${base}/pages/`)).data).toEqual([]);
    expect((await call(context, "GET", `/api/workspaces/acme/projects/${to}/pages/`)).data).toEqual([
      expect.objectContaining({ name: "Spec" }),
    ]);
  });

  it("shares a private doc with project members and tells each what they have", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const base = `/api/workspaces/acme/projects/${String(project.data.id)}`;
    const page = await call(context, "POST", `${base}/pages/`, { name: "Plan", access: 1 });
    const shares = `${base}/pages/${String(page.data.id)}/shares/`;
    expect((await call(context, "GET", shares)).data).toEqual([]);
    expect(page.data.shared_access).toBeNull();

    await call(context, "PUT", shares, {
      shares: [
        { user_id: "user-bob", access: "edit" },
        { user_id: "user-carol", access: "none" },
      ],
    });
    expect((await call(context, "GET", shares)).data).toEqual([{ user_id: "user-bob", access: "edit" }]);
  });

  it("creates, edits, versions, favorites and moves a standalone doc to/from a collection", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const projectId = String(project.data.id);

    const created = await call(context, "POST", "/api/workspaces/acme/pages/", {
      name: "Stand alone",
      description_binary: btoa("\x01\x02"),
      description_html: "<p>solo</p>",
    });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ name: "Stand alone", project_ids: [] });
    const pageId = String(created.data.id);

    const list = await call(context, "GET", "/api/workspaces/acme/pages/");
    expect(list.data).toEqual([expect.objectContaining({ id: pageId, project_ids: [] })]);

    await call(context, "POST", `/api/workspaces/acme/favorite-pages/${pageId}/`);
    expect((await call(context, "GET", `/api/workspaces/acme/pages/${pageId}/`)).data.is_favorite).toBe(true);

    const versions = (await call(context, "GET", `/api/workspaces/acme/pages/${pageId}/versions/`)).data as unknown[];
    expect(versions).toHaveLength(1);

    await call(context, "POST", `/api/workspaces/acme/pages/${pageId}/move/`, { new_project_id: projectId });
    expect((await call(context, "GET", `/api/workspaces/acme/projects/${projectId}/pages/`)).data).toEqual([
      expect.objectContaining({ id: pageId, name: "Stand alone", project_ids: [projectId] }),
    ]);

    await call(context, "POST", `/api/workspaces/acme/projects/${projectId}/pages/${pageId}/move/`, {
      new_project_id: null,
    });
    expect((await call(context, "GET", `/api/workspaces/acme/projects/${projectId}/pages/`)).data).toEqual([]);
  });
});
