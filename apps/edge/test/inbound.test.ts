// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Inbound webhooks (workspace-do.ts receiveInbound) and chat targets (slack.ts chatRequest).

import { describe, expect, it } from "vitest";
import { readInbound } from "../src/workspace/inbound-message";
import { chatRequest, isChatUrl } from "../src/workspace/slack";
import { call, callJson } from "./helpers";
import { expectCommitted, op, setupProject } from "./sync-helpers";

describe("inbound webhooks", () => {
  it("creates a work item from a POST to the secret address, into intake, for project admins only to set up", async () => {
    const p = await setupProject();
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { inbox_view: true })));
    const setup = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/inbound`;
    expect((await call(setup, { method: "POST", token: p.member2.token })).status).toBe(403);
    const made = await callJson<{ url: string }>(setup, { method: "POST", token: p.member.token });
    expect(made.status).toBe(201);
    const path = new URL(made.body.url).pathname;

    const posted = await callJson<{ key: string }>(path, {
      origin: null,
      body: { title: "Checkout fails on Safari", description: "Line one\n<script>x</script>", priority: "high" },
    });
    expect(posted.status).toBe(201);
    expect(posted.body.key).toMatch(/^[A-Z]+-\d+$/);
    const rows = await p.sql(
      "SELECT w.name, w.priority, w.description_html, i.status, i.source FROM work_items w JOIN intake_items i ON i.work_item_id = w.id WHERE w.name = ?",
      "Checkout fails on Safari"
    );
    expect(rows).toEqual([
      {
        name: "Checkout fails on Safari",
        priority: "high",
        description_html: "<p>Line one</p><p>&lt;script&gt;x&lt;/script&gt;</p>",
        status: -2,
        source: "FORMS",
      },
    ]);

    expect((await call(path, { origin: null, body: {} })).status).toBe(400);
    expect(
      (await call(path.replace(/[0-9a-f]{28}$/, "0".repeat(28)), { origin: null, body: { title: "x" } })).status
    ).toBe(404);
    // Turning it off stops the old address.
    expect((await call(setup, { method: "DELETE", token: p.member.token })).status).toBe(204);
    expect((await call(path, { origin: null, body: { title: "x" } })).status).toBe(404);
  });

  it("reads Sentry's own messages, and makes nothing of its other news", () => {
    const issue = {
      title: "ReferenceError: heck is not defined",
      culprit: "checkout.js",
      level: "error",
      url: "https://sentry.io/api/0/issues/1/",
      web_url: "https://sentry.io/issues/1/",
    };
    const wanted = { title: issue.title, text: "checkout.js\nhttps://sentry.io/issues/1/", priority: "high" };
    expect(readInbound({ action: "created", data: { issue } })).toEqual(wanted);
    expect(readInbound({ action: "triggered", data: { event: issue, triggered_rule: "Any error" } })).toEqual(wanted);
    expect(readInbound({ action: "resolved", data: { issue } })).toBeNull();
    // The older plugin: the error's own fields are at the top level.
    expect(
      readInbound({ message: "Timed out", culprit: "api", level: "warning", url: "https://sentry.io/2/", event: {} })
    ).toEqual({ title: "Timed out", text: "api\nhttps://sentry.io/2/", priority: "medium" });
    expect(readInbound({ title: "From a form", data: { colour: "red" } })?.title).toBe("From a form");
    expect(readInbound({})?.title).toBe("");
  });

  it("reads PagerDuty's new incidents and Datadog's alerts, and not their updates", () => {
    const incident = {
      title: "API is down",
      html_url: "https://acme.pagerduty.com/incidents/P1",
      service: { summary: "API Service" },
      priority: { summary: "P1" },
      urgency: "high",
    };
    const pagerDuty = (event_type: string, data: object = incident) => readInbound({ event: { event_type, data } });
    expect(pagerDuty("incident.triggered")).toEqual({
      title: "API is down",
      text: "API Service\nhttps://acme.pagerduty.com/incidents/P1",
      priority: "urgent",
    });
    expect(pagerDuty("incident.triggered", { ...incident, priority: null })?.priority).toBe("high");
    expect(pagerDuty("incident.resolved")).toBeNull();
    expect(pagerDuty("pagey.ping", { message: "Hello" })).toBeNull();

    const datadog = (alert_transition: string, priority = "P2") =>
      readInbound({ title: "[Triggered] Disk is full", description: "On web-1", priority, alert_transition });
    expect(datadog("Triggered")).toEqual({
      title: "[Triggered] Disk is full",
      text: "On web-1",
      priority: "high",
    });
    expect(datadog("No Data", "")?.priority).toBe("none");
    for (const repeat of ["Recovered", "Re-Triggered", "Renotify"]) expect(datadog(repeat)).toBeNull();
  });

  it("gives each tool an address of its own, and links to the alert", async () => {
    const p = await setupProject();
    const setup = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/inbound`;
    const create = async (tool: string) => {
      const made = await callJson<{ url: string }>(`${setup}?tool=${tool}`, { method: "POST", token: p.member.token });
      return new URL(made.body.url).pathname;
    };
    const zapier = await create("zapier");
    const datadog = await create("datadog");
    const send = async (path: string) =>
      (await call(path, { origin: null, body: { title: "Alert", description: "https://a.test/?a=1&b=2" } })).status;
    expect(await send(zapier)).toBe(201);
    expect(await p.sql("SELECT description_html FROM work_items WHERE name = 'Alert'")).toEqual([
      { description_html: '<p><a href="https://a.test/?a=1&amp;b=2">https://a.test/?a=1&amp;b=2</a></p>' },
    ]);

    // Replacing one tool's address, or turning it off, leaves the other's alone.
    const newer = await create("datadog");
    expect(await send(datadog)).toBe(404);
    expect((await call(`${setup}?tool=datadog`, { method: "DELETE", token: p.member.token })).status).toBe(204);
    expect(await send(newer)).toBe(404);
    expect(await send(zapier)).toBe(201);
    const enabled = async (query: string) =>
      (await callJson<{ enabled: boolean }>(`${setup}${query}`, { token: p.member.token })).body.enabled;
    expect(await enabled("?tool=zapier")).toBe(true);
    expect(await enabled("")).toBe(false);
    expect((await call(`${setup}?tool=other`, { method: "POST", token: p.member.token })).status).toBe(400);
  });

  it("posts to Slack, Discord and Teams (with Markdown links)", () => {
    const text = "Done: <https://app.test/i/1|LCH-1>";
    expect(chatRequest("https://hooks.slack.com/services/T000/B000/XXXXXXXX", text)?.body).toBe(
      JSON.stringify({ text })
    );
    const discord = "https://discord.com/api/webhooks/123456789012/abcdefghijklmnopqrstuvwxyz";
    const typed = String.raw`@everyone <https://app.test/i/1|LCH-1 a &lt;b&gt; &amp; \[c](https://evil.example)>`;
    expect(chatRequest(discord, typed)).toEqual({
      url: discord,
      body: JSON.stringify({
        content: String.raw`@everyone [LCH-1 a <b> & \\\[c\](https://evil.example)](https://app.test/i/1)`,
        allowed_mentions: { parse: [] },
      }),
    });
    expect(JSON.parse(chatRequest(discord, "x".repeat(5000))!.body).content).toHaveLength(2000);
    const teams =
      "https://default0a1b2c3d.83.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/0123456789abcdef/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=abc_DEF-123";
    const card = JSON.parse(chatRequest(teams, `${text}\nNext`)!.body).attachments[0].content;
    expect(card.body.map((block: { text: string }) => block.text)).toEqual([
      "Done: [LCH-1](https://app.test/i/1)",
      "Next",
    ]);
    expect(isChatUrl("https://evil.example/webhook")).toBe(false);
    expect(isChatUrl(teams.replace("powerplatform.com", "powerplatform.com.evil.example"))).toBe(false);
  });
});
