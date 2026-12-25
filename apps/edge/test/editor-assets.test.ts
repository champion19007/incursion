// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- each address is checked in turn */

// Images inside documents: uploaded into their own folder, shown at the addresses the editor
// uses, members only, and never removed by the orphan clean-up.

import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import { ORIGIN, signup } from "./helpers";
import { setupProject } from "./sync-helpers";

const headers = (token: string) => ({
  authorization: `Bearer ${token}`,
  origin: ORIGIN,
  "cf-connecting-ip": `test-${crypto.randomUUID()}`,
});

const upload = async (slug: string, token: string, body: string, kind?: string) => {
  const query = kind ? `&kind=${kind}` : "";
  const response = await exports.default.fetch(
    new Request(`${ORIGIN}/api/workspaces/${slug}/files/upload?name=pic.png${query}`, {
      method: "PUT",
      body,
      headers: { ...headers(token), "content-type": "image/png", "content-length": String(body.length) },
    })
  );
  return ((await response.json()) as { key: string }).key;
};

/** The asset id the web app makes from a key (base64url). */
const assetId = (key: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(key)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

const get = (path: string, token: string) =>
  exports.default.fetch(new Request(`${ORIGIN}${path}`, { headers: headers(token), redirect: "manual" }));

describe("images inside documents", () => {
  it("stores them in the editor folder and shows them to members at the editor's addresses", async () => {
    const p = await setupProject();
    const key = await upload(p.workspace.slug, p.member.token, "png-bytes", "editor");
    expect(key).toMatch(new RegExp(`^ws/${p.workspace.id}/editor/`));

    for (const path of [
      `/api/assets/v2/workspaces/${p.workspace.slug}/${assetId(key)}/`,
      `/api/assets/v2/workspaces/${p.workspace.slug}/projects/${p.projectId}/download/${assetId(key)}/`,
    ]) {
      const response = await get(path, p.member.token);
      expect(response.status).toBe(302);
      const file = await get(response.headers.get("location")!, p.member.token);
      expect(file.status).toBe(200);
      expect(await file.text()).toBe("png-bytes");
    }
  });

  it("refuses people outside the workspace, and keys outside the editor folder", async () => {
    const p = await setupProject();
    const key = await upload(p.workspace.slug, p.member.token, "png-bytes", "editor");
    const outsider = await signup("outsider");
    expect((await get(`/api/assets/v2/workspaces/${p.workspace.slug}/${assetId(key)}/`, outsider.token)).status).toBe(
      403
    );

    const attachment = await upload(p.workspace.slug, p.member.token, "attachment-bytes");
    const path = `/api/assets/v2/workspaces/${p.workspace.slug}/${assetId(attachment)}/`;
    expect((await get(path, p.member.token)).status).toBe(404);
    expect((await get(`/api/assets/v2/workspaces/${p.workspace.slug}/not-base64!/`, p.member.token)).status).toBe(404);
  });

  it("keeps them through the orphan clean-up, which still removes stray files", async () => {
    const p = await setupProject();
    const image = await upload(p.workspace.slug, p.member.token, "png-bytes", "editor");
    const stray = await upload(p.workspace.slug, p.member.token, "stray-bytes");
    const deleted = await runInDurableObject(p.stub, (instance: WorkspaceDO) =>
      instance.cleanupOrphanAttachments(Date.now() + 1000)
    );
    expect(deleted).toBe(1);
    expect(await env.FILES.head(image)).not.toBeNull();
    expect(await env.FILES.head(stray)).toBeNull();
  });
});
