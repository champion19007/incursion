// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Email digests of in-app notifications, and each person's choice of which kinds to get.

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { authStub, workspaceStub } from "../src/auth/stub";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import { callJson, signup } from "./helpers";
import { expectCommitted, op, setupProject } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

/** Notifications are emailed once they are a second old, so a burst within that second waits for the next digest. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 1100));

const sendDigests = (p: TProject) =>
  runInDurableObject(workspaceStub(env, p.workspace.id), (instance: WorkspaceDO) => instance.sendDigests());

// Digests only: putting someone in a workspace also emails them an invitation (helpers.addMember).
const mailTo = async (email: string) =>
  (await authStub(env).capturedMail(email)).filter((mail) => !mail.subject.includes("invited you"));

describe("email notification preferences", () => {
  it("start with every kind on and keep what the person changes", async () => {
    const user = await signup("prefs");
    const initial = await callJson("/api/auth/email-preferences", { token: user.token });
    expect(initial.body).toEqual({
      property_change: true,
      state_change: true,
      comment: true,
      mention: true,
      issue_completed: true,
    });
    const changed = await callJson("/api/auth/email-preferences", {
      token: user.token,
      method: "PATCH",
      body: { comment: false, nonsense: false, state_change: "no" },
    });
    expect(changed.body).toMatchObject({ comment: false, state_change: true });
    expect((await callJson("/api/auth/email-preferences", { token: user.token })).body).toMatchObject({
      comment: false,
    });
  });
});

// These wait a second each for notifications to be old enough, so allow more than the default.
describe("email digests", { timeout: 15_000 }, () => {
  it("emails each person one digest of their unread notifications, once", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member, { name: "Card payments" });
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { assignee_ids: [p.member2.id] })));
    const [due] = await p.sql("SELECT value FROM _meta WHERE key = 'digest_due_at'");
    expect(Number(due?.value)).toBeGreaterThan(Date.now());
    await settle();

    expect(await sendDigests(p)).toBe(1);
    const [mail, ...more] = await mailTo(p.member2.email);
    expect(more).toEqual([]);
    expect(mail?.subject).toMatch(/^1 update in /);
    expect(mail?.body).toContain("owner assigned you ALP-1 Card payments");
    expect(mail?.body).toContain(`/${p.workspace.slug}/notifications/`);
    // Nothing new: no second email.
    expect(await sendDigests(p)).toBe(0);
    expect(await mailTo(p.member2.email)).toHaveLength(1);
  });

  it("leaves out kinds the person turned off", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member2);
    await callJson("/api/auth/email-preferences", {
      token: p.member2.token,
      method: "PATCH",
      body: { comment: false },
    });
    expectCommitted(
      await p.run(
        p.member,
        op("comment", "create", crypto.randomUUID(), { work_item_id: itemId, body_html: "<p>Hi</p>" })
      )
    );
    const [state] = await p.sql(
      "SELECT id, name FROM states WHERE project_id = ? AND state_group = 'started'",
      p.projectId
    );
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { state_id: state!.id })));
    const notes = await p.sql("SELECT id, field FROM notifications WHERE receiver_id = ?", p.member2.id);
    expect(notes.map((n) => n.field).toSorted()).toEqual(["comment", "state"]);
    await settle();
    expect(await sendDigests(p)).toBe(1);
    const [mail] = await mailTo(p.member2.email);
    expect(mail?.body).toContain(`moved ALP-1 Item to ${String(state!.name)}`);
    expect(mail?.body).not.toContain("commented");
  });

  it("leaves out notifications read in the app before the digest", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member2);
    const [state] = await p.sql("SELECT id FROM states WHERE project_id = ? AND state_group = 'started'", p.projectId);
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { state_id: state!.id })));
    const [unread] = await p.sql("SELECT id FROM notifications WHERE receiver_id = ?", p.member2.id);
    expectCommitted(
      await p.run(
        p.member2,
        op("notification", "update", String(unread!.id), { read_at: Math.floor(Date.now() / 1000) })
      )
    );
    await settle();
    expect(await sendDigests(p)).toBe(0);
  });
});
