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

describe("favorites on edge", () => {
  it("favourites a project into a folder and marks it, and a doc favourite shows in the sidebar list", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const projectId = String(project.data.id);
    const F = "/api/workspaces/acme/user-favorites";

    const folder = await call(context, "POST", `${F}/`, {
      entity_type: "folder",
      name: "Work",
      entity_data: { name: "Work" },
    });
    expect(folder.data).toMatchObject({ is_folder: true, name: "Work", parent: null });
    const fav = await call(context, "POST", `${F}/`, {
      entity_type: "project",
      entity_identifier: projectId,
      project_id: projectId,
      entity_data: { name: "Launch" },
    });
    expect(fav.data).toMatchObject({ entity_type: "project", name: "Launch", entity_identifier: projectId });
    await call(context, "PATCH", `${F}/${String(fav.data.id)}/`, { parent: folder.data.id });
    expect((await call(context, "GET", `${F}/${String(folder.data.id)}/group/`)).data).toEqual([
      expect.objectContaining({ entity_identifier: projectId }),
    ]);
    expect((await call(context, "GET", `/api/workspaces/acme/projects/${projectId}/`)).data.is_favorite).toBe(true);

    const base = `/api/workspaces/acme/projects/${projectId}`;
    const page = await call(context, "POST", `${base}/pages/`, { name: "Spec" });
    await call(context, "POST", `${base}/favorite-pages/${String(page.data.id)}/`);
    expect(new Set((await call(context, "GET", `${F}/`)).data.map((f) => f.entity_type))).toEqual(
      new Set(["folder", "page", "project"])
    );
    expect((await call(context, "GET", `${base}/pages/${String(page.data.id)}/`)).data.is_favorite).toBe(true);

    // Removing the folder removes the favourites in it.
    await call(context, "DELETE", `${F}/${String(folder.data.id)}/`);
    expect((await call(context, "GET", `${F}/`)).data.map((f) => f.entity_type)).toEqual(["page"]);
    expect((await call(context, "GET", `/api/workspaces/acme/projects/${projectId}/`)).data.is_favorite).toBe(false);
  });
});
