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
  const project = await call(edge.context, "POST", "/api/workspaces/acme/projects/", {
    name: "Launch",
    identifier: "LCH",
  });
  return { ...edge, agile: `/api/workspaces/acme/projects/${String(project.data.id)}/agile` };
};

type TPage = { id: string; name: string; slug: string | null; html?: string };

describe("agile wiki on edge", () => {
  it("creates pages with addresses, lists and searches them, and opens one by its address", async () => {
    const { context, agile } = await setup();
    const home = await call(context, "POST", `${agile}/wiki/`, { name: "Home", slug: "home" });
    expect(home.data).toMatchObject({ name: "Home", slug: "home" });
    await call(context, "POST", `${agile}/wiki/`, { name: "Release checklist", slug: "release" });
    const list = (await call(context, "GET", `${agile}/wiki/`)).data as unknown as { results: TPage[]; count: number };
    expect(list.results.map((page) => page.name)).toEqual(["Home", "Release checklist"]);
    const found = (await call(context, "GET", `${agile}/wiki/?search=release`)).data as unknown as { results: TPage[] };
    expect(found.results.map((page) => page.slug)).toEqual(["release"]);
    const opened = (await call(context, "GET", `${agile}/wiki/?slug=home`)).data as unknown as { results: TPage[] };
    expect(opened.results[0]).toMatchObject({ name: "Home", html: "<p></p>" });

    // Without an address, a free one is made from the title.
    const made = async () => (await call(context, "POST", `${agile}/wiki/`, { name: "How we ship!", slug: "" })).data;
    expect((await made()).slug).toBe("how-we-ship");
    expect((await made()).slug).toBe("how-we-ship-2");
    await call(context, "PATCH", `${agile}/wiki/`, { id: String(home.data.id), slug: "start" });
    expect(((await call(context, "GET", `${agile}/wiki/?slug=start`)).data as unknown as { count: number }).count).toBe(
      1
    );
  });

  it("explains an address that is already taken", async () => {
    const { context, agile, server } = await setup();
    server.refuseNext = { status: 409, code: "slug_taken" };
    const taken = await call(context, "POST", `${agile}/wiki/`, { name: "Again", slug: "home" });
    expect(taken).toMatchObject({ status: 409, data: { detail: expect.stringContaining("already uses") } });
  });

  it("keeps the wiki links in the order given", async () => {
    const { context, agile } = await setup();
    expect((await call(context, "GET", `${agile}/wiki-links/`)).data).toEqual([]);
    const saved = (
      await call(context, "PUT", `${agile}/wiki-links/`, {
        links: [
          { title: "Design", url: "https://example.com/design" },
          { title: "Runbook", url: "https://example.com/runbook" },
        ],
      })
    ).data as unknown as { id: string; title: string }[];
    expect(saved.map((link) => link.title)).toEqual(["Design", "Runbook"]);
    await call(context, "PUT", `${agile}/wiki-links/`, { links: [saved[1], saved[0]] });
    const after = (await call(context, "GET", `${agile}/wiki-links/`)).data as unknown as { id: string }[];
    expect(after.map((link) => link.id)).toEqual([saved[1]!.id, saved[0]!.id]);
  });
});
