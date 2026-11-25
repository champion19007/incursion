// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Public projects: Discover, likes, the contact form and one work item's page (index.ts /spaces/*,
// auth-do.ts directory and likes, workspace-do.ts reportToDiscover, contactTarget, publicItem).

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub } from "../src/auth/stub";
import { call, callJson, signup, type TTestUser } from "./helpers";
import { setupProject } from "./sync-helpers";

const setup = async (settings: Record<string, unknown> = {}) => {
  const p = await setupProject();
  const path = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/publish`;
  const publish = (body: Record<string, unknown>) =>
    callJson<{ publish: { anchor: string } }>(path, { token: p.admin.token, body });
  const { anchor } = (await publish(settings)).body.publish;
  return { ...p, path, publish, anchor };
};

const discover = async (query = "") => (await call(`/spaces/discover${query}`, { origin: null })).text();

const form = (fields: Record<string, string>) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return body;
};

const like = (anchor: string, user?: TTestUser) =>
  call(`/spaces/like/${anchor}`, { method: "POST", redirect: "manual", ...(user && { token: user.token }) });

const contact = (anchor: string, fields: Record<string, string>, ip = `test-${crypto.randomUUID()}`) =>
  call(`/spaces/contact/${anchor}`, {
    method: "POST",
    raw: form(fields),
    redirect: "manual",
    headers: { "cf-connecting-ip": ip },
  });

describe("public projects", () => {
  it("lists a published project on Discover only when its admins choose so, and drops it when unpublished", async () => {
    const name = `Listed-${crypto.randomUUID().slice(0, 8)}`;
    const p = await setup();
    await call(`/api/workspaces/${p.workspace.slug}/projects/${p.projectId}`, {
      method: "PATCH",
      token: p.member.token,
      body: { name },
    });
    // Published but not listed: not on Discover.
    expect(await discover(`?q=${name}`)).not.toContain(p.anchor);

    await p.publish({ is_discoverable: true, looking_for_people: true, looking_note: "A designer, <b>two days</b>" });
    const listed = await discover();
    expect(listed).toContain(p.anchor);
    expect(listed).toContain("A designer, &lt;b&gt;two days&lt;/b&gt;");
    expect(listed).not.toContain("<b>two days</b>");

    expect((await call(p.path, { method: "DELETE", token: p.admin.token })).status).toBe(204);
    expect(await discover()).not.toContain(p.anchor);
  });

  it("lets signed-in people like a project once, and take the like back", async () => {
    const p = await setup({ is_discoverable: true });
    const fan = await signup("fan");

    // Not signed in: off to sign in, coming back to the page afterwards.
    const anonymous = await like(p.anchor);
    expect(anonymous.status).toBe(303);
    expect(anonymous.headers.get("location")).toContain(encodeURIComponent(`/spaces/issues/${p.anchor}`));

    const liked = await like(p.anchor, fan);
    expect(liked.headers.get("location")).toContain("notice=liked");
    expect(await authStub(env).likesOf(p.anchor)).toBe(1);
    expect(await (await call(`/spaces/issues/${p.anchor}?notice=liked`)).text()).toContain("Like · 1");

    expect((await like(p.anchor, fan)).headers.get("location")).toContain("notice=unliked");
    expect(await authStub(env).likesOf(p.anchor)).toBe(0);

    // A like from another site's form is refused.
    const forged = await call(`/spaces/like/${p.anchor}`, {
      method: "POST",
      token: fan.token,
      origin: "https://evil.example",
      redirect: "manual",
    });
    expect(forged.status).toBe(404);
    expect(await authStub(env).likesOf(p.anchor)).toBe(0);
  });

  it("emails a visitor's message to the project's admins only, and limits how often", async () => {
    const p = await setup();
    const message = { name: "Visitor", email: "visitor@newco.test", message: "Can I help with the design?" };
    // The form is off until the admins turn it on.
    expect((await contact(p.anchor, message)).status).toBe(404);

    await p.publish({ is_contact_enabled: true });
    expect(await (await call(`/spaces/issues/${p.anchor}`)).text()).toContain(`/spaces/contact/${p.anchor}`);
    const sent = await contact(p.anchor, message);
    expect(sent.headers.get("location")).toContain("notice=sent");
    const mail = await authStub(env).capturedMail(p.member.email);
    expect(mail.at(-1)!.body).toContain("Can I help with the design?");
    expect(mail.at(-1)!.body).toContain("visitor@newco.test");
    // The workspace admin is not a project admin, so gets nothing.
    expect(await authStub(env).capturedMail(p.admin.email)).toHaveLength(0);

    expect((await contact(p.anchor, { ...message, email: "not an address" })).headers.get("location")).toContain(
      "notice=invalid"
    );
    // The hidden field only bots fill in: told it worked, nothing sent.
    const before = (await authStub(env).capturedMail(p.member.email)).length;
    expect((await contact(p.anchor, { ...message, website: "spam.example" })).headers.get("location")).toContain(
      "notice=sent"
    );
    expect(await authStub(env).capturedMail(p.member.email)).toHaveLength(before);

    const ip = `test-${crypto.randomUUID()}`;
    const notices: string[] = [];
    for (let i = 0; i < 6; i++)
      // oxlint-disable-next-line no-await-in-loop -- in order, to reach the limit
      notices.push((await contact(p.anchor, message, ip)).headers.get("location") ?? "");
    expect(notices.at(-1)).toContain("notice=limit");
  });

  it("shows one work item on its own page, as text, with nothing private", async () => {
    const p = await setup();
    const { itemId } = await p.createItem(p.member, {
      name: "Public item",
      description_html: "<p>Steps</p><p><strong>one</strong> &amp; two &lt;b&gt;</p>",
    });
    const board = await (await call(`/spaces/issues/${p.anchor}`)).text();
    const key = /\/spaces\/issues\/[0-9a-f]{32}\/([A-Z0-9]+-\d+)/.exec(board)?.[1];
    expect(key).toBeDefined();

    const page = await call(`/spaces/issues/${p.anchor}/${key}`, { origin: null });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("Public item");
    expect(html).toContain("one &amp; two &lt;b&gt;");
    expect(html).not.toContain("<strong>");
    expect(html).not.toContain(itemId);
    expect((await call(`/spaces/issues/${p.anchor}/${key!.split("-")[0]}-99999`)).status).toBe(404);
  });

  it("lets only instance admins feature a project at the top of Discover", async () => {
    const p = await setup({ is_discoverable: true });
    const path = `/api/admin/discover/${p.anchor}`;
    expect((await call(path, { token: p.member.token, body: { featured: true } })).status).toBe(403);
    // Made an admin before their first call, which the session cache would remember.
    const operator = await signup("operator");
    await runInDurableObject(authStub(env), (_instance, state) => {
      state.storage.sql.exec("UPDATE users SET is_instance_admin = 1 WHERE id = ?", operator.id);
    });
    expect((await call(path, { token: operator.token, body: { featured: true } })).status).toBe(204);
    const entry = (await authStub(env).listDirectory({})).find((e) => e.anchor === p.anchor);
    expect(entry?.featured).toBe(1);
  });
});
