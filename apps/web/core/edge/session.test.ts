/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { createEdgeApi, EdgeHttpError } from "./session";

/** Answers every fetch with `body` and records what was asked. */
const stubFetch = (body: unknown, status = 200) => {
  const calls: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    })
  );
  return calls;
};

afterEach(() => vi.unstubAllGlobals());

describe("webhook calls to the server", () => {
  it("lists, creates, updates, regenerates and deletes at the server's paths", async () => {
    const api = createEdgeApi();
    const hook = { id: "h 1", url: "https://example.com/x" };

    let calls = stubFetch({ webhooks: [hook] });
    expect(await api.webhooks("my ws")).toEqual([hook]);
    expect(calls).toEqual([{ url: "/api/workspaces/my%20ws/webhooks", method: "GET", body: undefined }]);

    calls = stubFetch({ webhook: hook });
    expect(await api.createWebhook("acme", { url: hook.url, issue: true })).toEqual(hook);
    expect(calls[0]).toEqual({
      url: "/api/workspaces/acme/webhooks",
      method: "POST",
      body: { url: hook.url, issue: true },
    });

    calls = stubFetch({ webhook: hook });
    await api.updateWebhook("acme", "h 1", { is_active: false });
    expect(calls[0]).toEqual({
      url: "/api/workspaces/acme/webhooks/h%201",
      method: "PATCH",
      body: { is_active: false },
    });

    calls = stubFetch({ webhook: { ...hook, secret_key: "plane_wh_x" } });
    expect((await api.regenerateWebhookSecret("acme", "h 1")).secret_key).toBe("plane_wh_x");
    expect(calls[0]).toMatchObject({ url: "/api/workspaces/acme/webhooks/h%201/regenerate", method: "POST" });

    calls = stubFetch({});
    await api.deleteWebhook("acme", "h 1");
    expect(calls[0]).toMatchObject({ url: "/api/workspaces/acme/webhooks/h%201", method: "DELETE" });
  });

  it("turns a refusal into an error carrying the server's status and code", async () => {
    stubFetch({ error: "admin_required" }, 403);
    const error = await createEdgeApi()
      .webhooks("acme")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EdgeHttpError);
    expect(error).toMatchObject({ status: 403, data: { error: "admin_required" } });
  });
});
