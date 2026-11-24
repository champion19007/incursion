// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Publishing a project as a public read-only page (workspace-do.ts publishProject, public-board.ts).

import { describe, expect, it } from "vitest";
import { escapeHtml } from "../src/public-board";
import { call, callJson } from "./helpers";
import { expectCommitted, op, setupProject } from "./sync-helpers";

type TPublish = { id: string; anchor: string; is_comments_enabled: boolean; view_props: Record<string, boolean> };

const setup = async () => {
  const p = await setupProject();
  const path = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/publish`;
  const publish = (token: string, body: Record<string, unknown> = {}) =>
    callJson<{ publish: TPublish }>(path, { token, body });
  return { ...p, path, publish };
};

describe("publishing a project", () => {
  it("lets only project and workspace admins publish, at an unguessable address", async () => {
    const p = await setup();
    // member2 is a plain project member; the guest and outsider are not admins either.
    for (const user of [p.member2, p.guest, p.outsider])
      // oxlint-disable-next-line no-await-in-loop -- each refusal checked on its own
      expect((await p.publish(user.token)).status).toBe(403);
    const made = await p.publish(p.admin.token, { is_comments_enabled: true, view_props: { kanban: true } });
    expect(made.status).toBe(201);
    expect(made.body.publish.anchor).toMatch(/^[0-9a-f]{32}$/);
    expect(made.body.publish).toMatchObject({ is_comments_enabled: true, view_props: { kanban: true, list: false } });
    // Publishing again keeps the address and updates the settings.
    const again = await p.publish(p.admin.token, { is_comments_enabled: false });
    expect(again.body.publish.anchor).toBe(made.body.publish.anchor);
    expect(again.body.publish.is_comments_enabled).toBe(false);
    expect((await callJson<{ publish: TPublish }>(p.path, { token: p.admin.token })).body.publish.anchor).toBe(
      made.body.publish.anchor
    );
  });

  it("shows open work to anyone with the link, as text, with nothing private", async () => {
    const p = await setup();
    const { itemId } = await p.createItem(p.member, { name: '<script>alert("x")</script> Ship it' });
    expectCommitted(
      await p.run(
        p.member,
        op("comment", "create", crypto.randomUUID(), { work_item_id: itemId, body_html: "<p>secret plan</p>" })
      )
    );
    const { itemId: archived } = await p.createItem(p.member, { name: "Old and archived" });
    expectCommitted(await p.run(p.member, op("work_item", "update", archived, { archived_at: 1 })));
    const { anchor } = (await p.publish(p.admin.token)).body.publish;

    const page = await call(`/spaces/issues/${anchor}`, { origin: null });
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(page.headers.get("x-robots-tag")).toBe("noindex");
    const html = await page.text();
    expect(html).toContain("Alpha");
    expect(html).toContain(escapeHtml('<script>alert("x")</script> Ship it'));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("secret plan");
    expect(html).not.toContain("Old and archived");
    expect(html).not.toContain(p.member.email);
  });

  it("takes the page down when unpublished or when the project is archived, and refuses made-up addresses", async () => {
    const p = await setup();
    const { anchor } = (await p.publish(p.admin.token)).body.publish;
    expect((await call(`/spaces/issues/${anchor}`)).status).toBe(200);
    expect((await call(p.path, { method: "DELETE", token: p.member2.token })).status).toBe(403);
    expect((await call(p.path, { method: "DELETE", token: p.admin.token })).status).toBe(204);
    expect((await call(`/spaces/issues/${anchor}`)).status).toBe(404);
    expect((await callJson<{ publish: null }>(p.path, { token: p.admin.token })).body.publish).toBeNull();

    const second = (await p.publish(p.admin.token)).body.publish.anchor;
    expect(second).not.toBe(anchor);
    expectCommitted(await p.run(p.admin, op("project", "update", p.projectId, { archived_at: 1 })));
    expect((await call(`/spaces/issues/${second}`)).status).toBe(404);
    expect((await call("/spaces/issues/not-a-real-address")).status).toBe(404);
    expect((await call(`/spaces/issues/${"0".repeat(32)}`)).status).toBe(404);
  });
});
