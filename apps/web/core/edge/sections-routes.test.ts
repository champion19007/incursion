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

const setup = async () => {
  const edge = await createTestEdge();
  const P = "/api/workspaces/acme/projects";
  const project = await call(edge.context, "POST", `${P}/`, { name: "Launch", identifier: "LCH" });
  return { ...edge, base: `${P}/${String(project.data.id)}` };
};

describe("project sections on edge", () => {
  it("creates a section and lists it", async () => {
    const { context, base } = await setup();
    const created = await call(context, "POST", `${base}/sections`, { name: "Backlog" });
    expect(created.data.id).toBeTruthy();
    expect(created.data.name).toBe("Backlog");
    const list = await call(context, "GET", `${base}/sections`);
    expect(list.data.map((s) => (s as Record<string, unknown>).name)).toContain("Backlog");
  });

  it("lists every section of the project", async () => {
    const { context, base } = await setup();
    await call(context, "POST", `${base}/sections`, { name: "First" });
    await call(context, "POST", `${base}/sections`, { name: "Second" });
    const list = await call(context, "GET", `${base}/sections`);
    const names = list.data.map((s) => (s as Record<string, unknown>).name);
    expect(list.data.length).toBe(2);
    expect(names).toContain("First");
    expect(names).toContain("Second");
  });

  it("renames a section", async () => {
    const { context, base } = await setup();
    const created = await call(context, "POST", `${base}/sections`, { name: "Temp" });
    const id = String(created.data.id);
    const renamed = await call(context, "PATCH", `${base}/sections/${id}`, { name: "In progress" });
    expect(renamed.data.name).toBe("In progress");
  });

  it("deletes a section", async () => {
    const { context, base } = await setup();
    const created = await call(context, "POST", `${base}/sections`, { name: "Doomed" });
    const id = String(created.data.id);
    await call(context, "DELETE", `${base}/sections/${id}`);
    const list = await call(context, "GET", `${base}/sections`);
    expect(list.data.map((s) => (s as Record<string, unknown>).name)).not.toContain("Doomed");
  });
});
