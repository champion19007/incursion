// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Email to work item (inbound-email.ts): what a message sent to a project's address becomes, and what is refused.

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { rawEmail } from "../src/auth/google";
import type { Env } from "../src/env";
import worker from "../src/index";
import { call, callJson, ORIGIN } from "./helpers";
import { expectCommitted, op, setupProject } from "./sync-helpers";

/** Hands the Worker a message as Email Routing does, and returns why it was refused, if it was. */
const deliver = async (to: string, lines: string[], { from = "ann@acme.example", size = 0 } = {}) => {
  const raw = lines.join("\r\n");
  const headers = new Headers();
  for (const line of lines.slice(0, lines.indexOf(""))) {
    const colon = line.indexOf(":");
    headers.append(line.slice(0, colon), line.slice(colon + 1).trim());
  }
  let refused: string | null = null;
  const message = {
    from,
    to,
    headers,
    raw: new Response(raw).body!,
    rawSize: size || raw.length,
    setReject: (reason: string) => void (refused = reason),
  };
  await worker.email(message as unknown as ForwardableEmailMessage, env as unknown as Env);
  return refused;
};

const plain = (subject: string, text = "Hello", extra: string[] = []) => [
  "From: Ann Lee <ann@acme.example>",
  `Subject: ${subject}`,
  ...extra,
  "Content-Type: text/plain; charset=utf-8",
  "",
  text,
];

const setup = async () => {
  const p = await setupProject();
  const path = `/api/workspaces/${p.workspace.slug}/projects/${p.projectId}/inbound`;
  const made = await callJson<{ url: string; email: string }>(path, { method: "POST", token: p.member.token });
  const items = () =>
    p.sql(
      `SELECT w.name, w.priority, w.description_html, w.created_by, i.source FROM work_items w
       LEFT JOIN intake_items i ON i.work_item_id = w.id WHERE w.project_id = ? ORDER BY w.sequence_id`,
      p.projectId
    );
  return { ...p, path, email: made.body.email, url: made.body.url, items };
};

describe("email to work item", () => {
  it("turns an email into a work item, in intake when the project uses it", async () => {
    const p = await setup();
    expect(p.email).toMatch(/^in\+[0-9a-f]{60}@mail\.example$/);
    expect(p.email.split("@")[0]!.length).toBeLessThanOrEqual(64);

    expect(await deliver(p.email, plain("Checkout fails", "Line one\r\n<script>x</script>"))).toBeNull();
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { inbox_view: true })));
    // Mail systems may change the case of an address, and a subject may be missing.
    expect(await deliver(p.email.toUpperCase(), plain(""))).toBeNull();
    const from = "<p>From: Ann Lee &lt;ann@acme.example&gt;</p>";
    const common = { priority: "none", created_by: p.member.id };
    expect(await p.items()).toEqual([
      {
        ...common,
        name: "Checkout fails",
        description_html: `${from}<p>Line one</p><p>&lt;script&gt;x&lt;/script&gt;</p>`,
        source: null,
      },
      { ...common, name: "(no subject)", description_html: `${from}<p>Hello</p>`, source: "EMAIL" },
    ]);
  });

  it("keeps only the words of an HTML email, and leaves attachments out", async () => {
    const p = await setup();
    const html =
      "<html><head><title>T</title><style>p{color:red}</style></head><body><p>Hello <b>you</b> &lt;b&gt;</p>" +
      '<script>alert(1)</script><p><a href="javascript:x">link</a><img src=x onerror=alert(1)></p></body></html>';
    const mixed = [
      "From: ann@acme.example",
      "Subject: =?UTF-8?B?w4l0w6k=?=",
      "Content-Type: multipart/mixed; boundary=x",
      "",
      "--x",
      "Content-Type: text/html; charset=utf-8",
      "",
      html,
      "--x",
      "Content-Type: application/pdf",
      "Content-Transfer-Encoding: base64",
      "Content-Disposition: attachment; filename=a.pdf",
      "",
      "SGVsbG8=",
      "--x--",
    ];
    expect(await deliver(p.email, mixed)).toBeNull();
    expect(await p.items()).toMatchObject([
      {
        name: "Été",
        description_html: "<p>From: &lt;ann@acme.example&gt;</p><p>Hello you &lt;b&gt;</p><p>link</p>",
      },
    ]);
  });

  it("refuses what is too large, and addresses that are wrong or switched off", async () => {
    const p = await setup();
    expect(await deliver(p.email, plain("Big"), { size: 1_000_001 })).toContain("over 1 MB");
    const wrong = "No such address.";
    expect(await deliver("in@mail.example", plain("x"))).toBe(wrong);
    expect(await deliver(p.email.replace(/^in\+.{8}/, "in+00000000"), plain("x"))).toBe(wrong);
    const off = "This address does not accept email any more.";
    expect(await deliver(p.email.replace(/.{28}@/, `${"0".repeat(28)}@`), plain("x"))).toBe(off);
    expect((await call(p.path, { method: "DELETE", token: p.member.token })).status).toBe(204);
    expect(await deliver(p.email, plain("x"))).toBe(off);
    expect(await p.items()).toEqual([]);
  });

  it("drops automatic mail in silence, Incursion's own included, but takes mail from a group", async () => {
    const p = await setup();
    for (const header of ["Auto-Submitted: auto-replied", "Precedence: bulk", "Precedence: auto_reply"]) {
      // oxlint-disable-next-line no-await-in-loop -- one message at a time
      expect(await deliver(p.email, plain("Out of office", "Away", [header]))).toBeNull();
    }
    expect(await deliver(p.email, plain("Undelivered"), { from: "" })).toBeNull();
    const own = rawEmail("me@acme.example", p.email, "LCH-1 changed", "text").replaceAll("-", "+").replaceAll("_", "/");
    expect(await deliver(p.email, atob(own).split("\r\n"))).toBeNull();
    expect(await p.items()).toEqual([]);

    const group = ["Precedence: list", "Auto-Submitted: no"];
    expect(await deliver(p.email, plain("From a group", "Hi", group))).toBeNull();
    expect(await p.items()).toHaveLength(1);
  });

  it("shares the web address's token and hourly limit", async () => {
    const p = await setup();
    const token = p.email.split("@")[0]!.slice(-28);
    expect(p.url.endsWith(`/${token}`)).toBe(true);
    await p.sql("UPDATE inbound_hooks SET window_start = unixepoch(), window_count = 59");
    expect(await deliver(p.email, plain("The 60th"))).toBeNull();
    expect(await deliver(p.email, plain("The 61st"))).toContain("too many requests");
    const posted = await call(new URL(p.url).pathname, { origin: null, body: { title: "x" } });
    expect(posted.status).toBe(429);
  });

  it("shows no email address until the server has a domain for it", async () => {
    const p = await setup();
    const ask = async (method: string, extra: Partial<Env>) => {
      const headers = { authorization: `Bearer ${p.member.token}`, origin: ORIGIN };
      const request = new Request(`${ORIGIN}${p.path}`, { method, headers });
      const context = { waitUntil: () => undefined } as unknown as ExecutionContext;
      const settings = { ...env, ...extra } as unknown as Env;
      return (await worker.fetch(request as Parameters<typeof worker.fetch>[0], settings, context)).json();
    };
    expect(await ask("GET", {})).toEqual({ enabled: true, takesEmail: true });
    expect(await ask("GET", { INBOUND_EMAIL_DOMAIN: "" })).toEqual({ enabled: true, takesEmail: false });
    expect(await ask("POST", { INBOUND_EMAIL_DOMAIN: "" })).toMatchObject({ email: null });
  });
});
