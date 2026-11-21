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

describe("provider connections on edge", () => {
  it("adds a connection, shows its secret once, lists it and removes it", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const path = `/api/workspaces/acme/projects/${String(project.data.id)}/agile/integrations/`;
    expect((await call(context, "GET", path)).data).toEqual([]);

    const created = await call(context, "POST", path, { provider: "github", repository: "acme/shop" });
    const id = String(created.data.id);
    expect(created.data).toEqual({
      id,
      secret: `secret-for-${id}`,
      receiver_path: expect.stringMatching(new RegExp(`^/api/agile-hooks/[^/]+/${id}$`)) as unknown,
    });

    // The list never carries the secret.
    const listed = (await call(context, "GET", path)).data;
    expect(listed).toEqual([
      {
        id,
        provider: "github",
        repository: "acme/shop",
        is_active: true,
        receiver_path: created.data.receiver_path,
        deliveries: [],
      },
    ]);
    expect(JSON.stringify(listed)).not.toContain("secret");

    expect((await call(context, "DELETE", path, { id: "missing-connection" })).status).toBe(404);
    expect((await call(context, "DELETE", path, { id })).status).toBe(204);
    expect((await call(context, "GET", path)).data).toEqual([]);
  });

  it("refuses Slack, an unknown provider and a repository that is not a path", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const path = `/api/workspaces/acme/projects/${String(project.data.id)}/agile/integrations/`;
    const post = async (body: unknown) => (await call(context, "POST", path, body)).data;
    expect(await post({ provider: "slack", webhook_url: "https://hooks.slack.com/services/T/B/x" })).toEqual({
      detail: "Slack connections are not available on this backend yet.",
    });
    expect(await post({ provider: "gogs", repository: "acme/shop" })).toEqual({
      provider: ["Choose GitHub, GitLab or Bitbucket."],
    });
    const hint = { detail: "Enter the exact provider repository path, such as owner/repository." };
    expect(await post({ provider: "github", repository: "not a path!" })).toEqual(hint);
    expect(await post({ provider: "github" })).toEqual(hint);
    expect((await call(context, "GET", path)).data).toEqual([]);
  });
});
