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

  it("adds a Slack connection, sending its webhook address to the server and never to the copy", async () => {
    const { context, slackWebhooks } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const path = `/api/workspaces/acme/projects/${String(project.data.id)}/agile/integrations/`;
    const url = "https://hooks.slack.com/services/T000/B000/abcdefghij";
    const created = await call(context, "POST", path, { provider: "slack", webhook_url: url });
    const id = String(created.data.id);
    expect(created.data).toEqual({ id, secret: null, receiver_path: null });
    expect(slackWebhooks.get(id)).toBe(url);
    const listed = (await call(context, "GET", path)).data;
    expect(listed).toEqual([expect.objectContaining({ id, provider: "slack", receiver_path: null })]);
    expect(JSON.stringify(listed)).not.toContain("hooks.slack.com");
  });

  it("refuses a non-Slack address, an unknown provider and a repository that is not a path", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const path = `/api/workspaces/acme/projects/${String(project.data.id)}/agile/integrations/`;
    const post = async (body: unknown) => (await call(context, "POST", path, body)).data;
    // Only hooks.slack.com: the server must not be made to call anywhere else.
    expect(await post({ provider: "slack", webhook_url: "https://evil.example.com/services/T/B/x" })).toEqual({
      detail: "Paste a Slack incoming-webhook address: https://hooks.slack.com/services/…",
    });
    expect(await post({ provider: "gitea", repository: "acme/shop" })).toEqual({
      provider: ["Choose GitHub, GitLab, Bitbucket or Slack."],
    });
    const hint = { detail: "Enter the exact provider repository path, such as owner/repository." };
    expect(await post({ provider: "github", repository: "not a path!" })).toEqual(hint);
    expect(await post({ provider: "github" })).toEqual(hint);
    expect((await call(context, "GET", path)).data).toEqual([]);
  });
});
