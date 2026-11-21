// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Slack connections: changes posted to a channel through an incoming webhook (workspace/slack.ts).

import { afterEach, describe, expect, it, vi } from "vitest";
import { call } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

const SLACK = "https://hooks.slack.com/services/T000/B000/abcdefghij";

const setup = async () => {
  const p = await setupProject();
  const integrationId = uuid();
  expectCommitted(
    await p.run(
      p.member,
      op("agile_integration", "create", integrationId, {
        project_id: p.projectId,
        provider: "slack",
        repository: "slack",
      })
    )
  );
  const setUrl = (token: string, url: string) =>
    call(`/api/workspaces/${p.workspace.slug}/agile-hooks/${integrationId}/slack-url`, {
      method: "PUT",
      token,
      body: { url },
    });
  return { ...p, integrationId, setUrl };
};

afterEach(() => vi.restoreAllMocks());

describe("Slack connections", () => {
  it("takes only a hooks.slack.com address, only from whoever made the connection, and stores it encrypted", async () => {
    const p = await setup();
    expect((await p.setUrl(p.member.token, "https://evil.example.com/services/T/B/abcdefghij")).status).toBe(400);
    expect((await p.setUrl(p.member2.token, SLACK)).status).toBe(404);
    expect((await p.setUrl(p.member.token, SLACK)).status).toBe(204);

    const stored = await p.sql("SELECT value FROM integration_secrets WHERE integration_id = ?", p.integrationId);
    expect(stored).toHaveLength(1);
    expect(String(stored[0]!.value)).not.toContain("slack.com");
    // Nobody's copy carries it.
    const snapshot = await p.snapshot(p.member);
    expect(JSON.stringify(snapshot)).not.toContain("hooks.slack.com");
  });

  it("posts new work items, status changes and comments to the channel", async () => {
    const p = await setup();
    await p.setUrl(p.member.token, SLACK);
    const posted: { url: string; text: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      posted.push({ url: String(input), text: String(JSON.parse(String(init?.body)).text) });
      return new Response("ok");
    });

    const { itemId } = await p.createItem(p.member, { name: "Fix <login> & more" });
    const done = (
      await p.sql("SELECT id FROM states WHERE project_id = ? AND state_group = 'completed'", p.projectId)
    )[0]!;
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { state_id: done.id })));
    expectCommitted(
      await p.run(
        p.member,
        op("comment", "create", uuid(), { work_item_id: itemId, body_html: "<p>Looks <b>good</b></p>" })
      )
    );
    // A change Slack does not hear about.
    expectCommitted(await p.run(p.member, op("work_item", "update", itemId, { priority: "high" })));

    await vi.waitFor(() => expect(posted).toHaveLength(3));
    expect(posted.every((post) => post.url === SLACK)).toBe(true);
    expect(posted[0]!.text).toMatch(/created <https?:\/\/[^|]+\/browse\/ALP-1\|ALP-1 Fix &lt;login&gt; &amp; more>/);
    expect(posted[1]!.text).toContain("moved");
    expect(posted[2]!.text).toContain("commented on");
    expect(posted[2]!.text).toContain("Looks good");
  });

  it("records a failed post on the connection, so the settings screen can show it", async () => {
    const p = await setup();
    await p.setUrl(p.member.token, SLACK);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("no_service", { status: 404 }));
    await p.createItem(p.member, { name: "One" });
    await vi.waitFor(async () => {
      const failures = await p.sql(
        "SELECT event, result FROM agile_deliveries WHERE integration_id = ?",
        p.integrationId
      );
      expect(failures).toEqual([{ event: "slack", result: JSON.stringify({ sent: false, status: 404 }) }]);
    });
  });
});
