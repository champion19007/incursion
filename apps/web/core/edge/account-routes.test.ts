/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
import { EdgeHttpError } from "./session";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> };
};

describe("signing in and inviting on edge", () => {
  it("sends a sign-in link for a forgotten password, and says email works", async () => {
    const { context, signInLinks } = await createTestEdge();
    expect((await call(context, "GET", "/api/instances/")).data.config).toMatchObject({ is_smtp_configured: true });
    expect((await call(context, "POST", "/auth/forgot-password/", { email: "" })).status).toBe(400);
    expect((await call(context, "POST", "/auth/forgot-password/", { email: "bob@example.com" })).status).toBe(201);
    expect(signInLinks).toEqual(["bob@example.com"]);
  });

  it("opens the app when the server answers with an error, and says so when it does not answer", async () => {
    const { context } = await createTestEdge();
    context.api.authConfig = () => Promise.reject(new EdgeHttpError(500, {}));
    expect((await call(context, "GET", "/api/instances/")).data.config).toMatchObject({ enable_signup: false });
    context.api.authConfig = () => Promise.reject(new TypeError("Failed to fetch"));
    expect((await call(context, "GET", "/api/instances/")).status).toBe(500);
  });

  it("shows the GitHub and Google buttons only when the Worker has them configured", async () => {
    const { context } = await createTestEdge();
    expect((await call(context, "GET", "/api/instances/")).data.config).toMatchObject({
      is_github_enabled: false,
      is_google_enabled: false,
    });
    context.api.authConfig = () =>
      Promise.resolve({
        allowSignup: true,
        googleEnabled: false,
        githubEnabled: true,
        gitlabEnabled: false,
        customersEnabled: false,
      });
    expect((await call(context, "GET", "/api/instances/")).data.config).toMatchObject({ is_github_enabled: true });
  });

  it("tells whether the person is an instance admin", async () => {
    const { context } = await createTestEdge();
    expect((await call(context, "GET", "/api/users/me/instance-admin/")).data).toEqual({ is_instance_admin: false });
  });

  it("says where to copy the sign-up link when an invitation email could not go out", async () => {
    const { context } = await createTestEdge();
    const invite = (email: string) =>
      call(context, "POST", "/api/workspaces/acme/invitations/", { emails: [{ email, role: 15 }] });
    expect((await invite("new@newco.test")).data).toEqual({ message: "Members added or invited" });
    const unsent = await invite("nomail@newco.test");
    expect(unsent.data).toMatchObject({ email_not_sent: true });
    // The link itself is on the invitation's row (invite_link), copied with ⋯ > Copy link.
    expect(String(unsent.data.message)).toContain("nomail@newco.test");
    expect(String(unsent.data.message)).toContain("Copy link");
  });
});
