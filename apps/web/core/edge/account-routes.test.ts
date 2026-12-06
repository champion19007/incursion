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
  return { status, data: data as Record<string, unknown> };
};

describe("signing in and inviting on edge", () => {
  it("sends a password reset link for a forgotten password, and says email works", async () => {
    const { context, resetLinks } = await createTestEdge();
    expect((await call(context, "GET", "/api/instances/")).data.config).toMatchObject({ is_smtp_configured: true });
    expect((await call(context, "POST", "/auth/forgot-password/", { email: "" })).status).toBe(400);
    expect((await call(context, "POST", "/auth/forgot-password/", { email: "bob@example.com" })).status).toBe(201);
    expect(resetLinks).toEqual(["bob@example.com"]);
  });

  it("shows the GitHub and Google buttons only when the Worker has them configured", async () => {
    const { context } = await createTestEdge();
    expect((await call(context, "GET", "/api/instances/")).data.config).toMatchObject({
      is_github_enabled: false,
      is_google_enabled: false,
      is_gitlab_enabled: false,
    });
    context.api.authConfig = () =>
      Promise.resolve({ allowSignup: true, googleEnabled: false, githubEnabled: true, gitlabEnabled: true });
    expect((await call(context, "GET", "/api/instances/")).data.config).toMatchObject({
      is_github_enabled: true,
      is_gitlab_enabled: true,
    });
  });

  it("tells whether the person is an instance admin", async () => {
    const { context } = await createTestEdge();
    expect((await call(context, "GET", "/api/users/me/instance-admin/")).data).toEqual({ is_instance_admin: false });
  });

  it("invites people who have an account too, and they accept from their invitations page", async () => {
    const { context, me } = await createTestEdge();
    await call(context, "POST", "/api/workspaces/acme/invitations/", { emails: [{ email: me.email, role: 15 }] });
    const mine = await call(context, "GET", "/api/users/me/workspaces/invitations/");
    const list = mine.data as unknown as { id: string; workspace: { slug: string } }[];
    expect(list.map((i) => i.workspace.slug)).toEqual(["acme"]);
    const accepted = await call(context, "POST", "/api/users/me/workspaces/invitations/", {
      invitations: [list[0]!.id],
    });
    expect(accepted.data.joined).toHaveLength(1);
    expect((await call(context, "GET", "/api/users/me/workspaces/invitations/")).data).toEqual([]);
  });

  it("says how they can still join when an invitation email could not go out", async () => {
    const { context } = await createTestEdge();
    const invite = (email: string) =>
      call(context, "POST", "/api/workspaces/acme/invitations/", { emails: [{ email, role: 15 }] });
    expect((await invite("new@newco.test")).data).toEqual({ message: "Invitations sent" });
    const unsent = await invite("nomail@newco.test");
    expect(unsent.data).toMatchObject({ email_not_sent: true });
    expect(String(unsent.data.message)).toContain("Continue with Google");
  });
});
