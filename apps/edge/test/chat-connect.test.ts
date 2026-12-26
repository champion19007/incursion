// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Connecting a Slack or Discord channel with one approval (src/auth/chat.ts).

import { describe, expect, it } from "vitest";
import { chatAddress, chatAuthUrl } from "../src/auth/chat";
import { messagePage } from "../src/auth/page";
import { call, callJson, ORIGIN, signup } from "./helpers";

const client = { id: "client", secret: "hush" };
const DISCORD = `https://discord.com/api/webhooks/123456789012345678/${"a".repeat(60)}`;

describe("a channel connected with one approval", () => {
  it("asks only to post to one channel, and reads its address from the answer", async () => {
    const url = new URL(chatAuthUrl("discord", client, ORIGIN, "state-1"));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      scope: "webhook.incoming",
      state: "state-1",
      redirect_uri: `${ORIGIN}/api/connect/discord/callback`,
    });
    const sent: string[] = [];
    const answers = (answer: object) =>
      ((_url: string, init: RequestInit) => {
        sent.push(String(init.body));
        return Promise.resolve(Response.json(answer));
      }) as unknown as typeof fetch;
    expect(await chatAddress("discord", client, ORIGIN, "code-1", answers({ webhook: { url: DISCORD } }))).toBe(
      DISCORD
    );
    expect(sent[0]).toContain("code=code-1");
    const slack = "https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX";
    expect(
      await chatAddress("slack", client, ORIGIN, "c", answers({ ok: true, incoming_webhook: { url: slack } }))
    ).toBe(slack);
    // Only an address of theirs: the server would post to it.
    const inside = answers({ webhook: { url: "https://db.internal/x" } });
    await expect(chatAddress("discord", client, ORIGIN, "c", inside)).rejects.toThrow();
    await expect(chatAddress("slack", client, ORIGIN, "c", answers({ ok: false }))).rejects.toThrow();
  });

  it("is offered only where this server has an app, to signed-in people", async () => {
    const config = await callJson<{ connect: object; slackAppUrl: null }>("/api/auth/config");
    expect(config.body).toMatchObject({ connect: { slack: false, discord: false }, slackAppUrl: null });
    expect((await call("/api/connect/discord/start")).status).toBe(401);
    const { token } = await signup("owner");
    expect((await call("/api/connect/discord/start", { token })).status).toBe(404);
    expect((await call("/api/connect/other/start", { token })).status).toBe(404);
  });

  it("cannot break out of the page that hands it over", async () => {
    const html = await messagePage("t", "m", 200, {}, undefined, "connect-slack", "</script><script>alert(1)").text();
    expect(html).not.toContain("</script><script>alert");
  });
});
