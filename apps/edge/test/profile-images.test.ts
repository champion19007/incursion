// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Profile pictures and covers (index.ts, auth-do.ts setUserImages, workspace-do.ts setMemberAvatar).

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addMember, call, callJson, createWorkspace, signup, type TTestUser } from "./helpers";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const upload = (user: TTestUser, kind: string, body: BodyInit = PNG, type = "image/png") =>
  callJson<{ url: string; error?: string }>(`/api/users/me/images?kind=${kind}`, {
    method: "PUT",
    token: user.token,
    raw: body,
    headers: { "content-type": type },
  });

const setImages = (user: TTestUser, body: Record<string, unknown>) =>
  callJson<{ user: { avatarUrl: string; coverUrl: string }; error?: string }>("/api/users/me/images", {
    method: "PATCH",
    token: user.token,
    body,
  });

describe("profile images", () => {
  it("takes only images of 5 MB or less, of a known kind", async () => {
    const ana = await signup("ana");
    expect((await upload(ana, "avatar")).status).toBe(201);
    expect((await upload(ana, "banner")).status).toBe(400);
    expect((await upload(ana, "avatar", "<svg onload=alert(1)>", "image/svg+xml")).status).toBe(415);
    expect((await upload(ana, "avatar", "<script>", "text/html")).status).toBe(415);
    expect((await upload(ana, "avatar", new Uint8Array(5 * 1024 * 1024 + 1))).status).toBe(413);
  });

  it("serves images to signed-in people only, as images", async () => {
    const ana = await signup("ana");
    const { url } = (await upload(ana, "avatar")).body;
    expect(url).toMatch(new RegExp(`^/api/users/images/${ana.id}/avatar/[0-9a-f-]{36}$`));
    expect((await call(url)).status).toBe(401);
    const seen = await call(url, { token: (await signup("ben")).token });
    expect(seen.status).toBe(200);
    expect(seen.headers.get("content-type")).toBe("image/png");
    expect(seen.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await call(`/api/users/images/${ana.id}/avatar/../../secrets`, { token: ana.token })).status).toBe(404);
  });

  it("sets only your own images, shows them everywhere, and deletes the ones replaced", async () => {
    const ana = await signup("ana");
    const ben = await signup("ben");
    const workspace = await createWorkspace(ana);
    await addMember(workspace.slug, ana, ben, 15);
    const bensImage = (await upload(ben, "avatar")).body.url;
    expect(await setImages(ana, { avatarUrl: bensImage })).toMatchObject({
      status: 400,
      body: { error: "invalid_image" },
    });
    expect((await setImages(ana, { avatarUrl: "https://evil.example/track.png" })).status).toBe(400);

    const first = (await upload(ana, "avatar")).body.url;
    const cover = (await upload(ana, "cover")).body.url;
    expect((await setImages(ana, { avatarUrl: first, coverUrl: cover })).body.user).toMatchObject({
      avatarUrl: first,
      coverUrl: cover,
    });
    expect(
      (await callJson<{ user: { avatarUrl: string } }>("/api/auth/me", { token: ana.token })).body.user.avatarUrl
    ).toBe(first);
    const members = async () =>
      (
        await callJson<{ members: { userId: string; avatarUrl: string }[] }>(
          `/api/workspaces/${workspace.slug}/members`,
          {
            token: ben.token,
          }
        )
      ).body.members.find((m) => m.userId === ana.id)?.avatarUrl;
    expect(await members()).toBe(first);

    const second = (await upload(ana, "avatar")).body.url;
    await setImages(ana, { avatarUrl: second });
    expect(await members()).toBe(second);
    // The first picture's file is gone; the cover is untouched.
    expect(await env.FILES.head(`users/${first.slice("/api/users/images/".length)}`)).toBeNull();
    expect(await env.FILES.head(`users/${cover.slice("/api/users/images/".length)}`)).not.toBeNull();

    await setImages(ana, { avatarUrl: "" });
    expect(await members()).toBe("");
  });

  it("brings the picture along when someone joins another workspace", async () => {
    const ana = await signup("ana");
    const ben = await signup("ben");
    const url = (await upload(ben, "avatar")).body.url;
    await setImages(ben, { avatarUrl: url });
    const workspace = await createWorkspace(ana);
    await addMember(workspace.slug, ana, ben, 15);
    const listed = await callJson<{ members: { userId: string; avatarUrl: string }[] }>(
      `/api/workspaces/${workspace.slug}/members`,
      { token: ana.token }
    );
    expect(listed.body.members.find((m) => m.userId === ben.id)?.avatarUrl).toBe(url);
  });
});
