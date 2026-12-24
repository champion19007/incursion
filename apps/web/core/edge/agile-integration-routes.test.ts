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

  it.each([
    "https://hooks.slack.com/services/T000/B000/abcdefghij",
    "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz",
    "https://default0a1b2c3d.83.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/0123456789abcdef/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=abc_DEF-123",
  ])("adds a chat connection, sending its webhook address to the server and never to the copy: %s", async (url) => {
    const { context, slackWebhooks } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const path = `/api/workspaces/acme/projects/${String(project.data.id)}/agile/integrations/`;
    const created = await call(context, "POST", path, { provider: "slack", webhook_url: url });
    const id = String(created.data.id);
    expect(created.data).toEqual({ id, secret: null, receiver_path: null });
    expect(slackWebhooks.get(id)).toBe(url);
    const listed = (await call(context, "GET", path)).data;
    expect(listed).toEqual([expect.objectContaining({ id, provider: "slack", receiver_path: null })]);
    expect(JSON.stringify(listed)).not.toContain(url);
  });

  it("refuses an address of no chat tool, an unknown provider and a repository that is not a path", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", {
      name: "Launch",
      identifier: "LCH",
    });
    const path = `/api/workspaces/acme/projects/${String(project.data.id)}/agile/integrations/`;
    const post = async (body: unknown) => (await call(context, "POST", path, body)).data;
    // Only the three chat tools' own: the server must not be made to call anywhere else.
    expect(await post({ provider: "slack", webhook_url: "https://evil.example.com/services/T/B/x" })).toEqual({
      detail: "Paste an incoming-webhook address from Slack, Discord or Microsoft Teams.",
    });
    expect(await post({ provider: "gitea", repository: "acme/shop" })).toEqual({
      provider: ["Choose GitHub, GitLab, Bitbucket, Gitea or Gogs, or a chat tool."],
    });
    const hint = { detail: "Enter the exact provider repository path, such as owner/repository." };
    expect(await post({ provider: "github", repository: "not a path!" })).toEqual(hint);
    expect(await post({ provider: "github" })).toEqual(hint);
    expect((await call(context, "GET", path)).data).toEqual([]);
  });
});
