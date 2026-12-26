// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Email to work item. Cloudflare Email Routing hands the Worker each message sent to a project's
// address (docs/operations.md, "Email to work item"); from there it is an inbound webhook: the same
// token, hourly limit and permissions (workspace-do.ts receiveInbound). Attachments are left out.
// Nothing a sender writes is trusted: only the secret in the address counts, never the From line.

import PostalMime from "postal-mime";
import { authStub, workspaceStub } from "./auth/stub";
import type { Env } from "./env";
import { MAX_HOOK_BYTES } from "./workspace/hooks";
import { plainText } from "./workspace/slack";

/** The longest description receiveInbound keeps. */
const MAX_TEXT = 20_000;

/**
 * A project's email address. The part before the @ is 63 characters, and email allows 64. Its "+" lets
 * one routing rule, for in@<domain>, receive every project's mail.
 */
export const inboundAddress = (domain: string, workspaceId: string, token: string) =>
  `in+${workspaceId.replaceAll("-", "")}${token}@${domain}`;

const ADDRESS = /^in\+([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})([0-9a-f]{28})@/;

/**
 * Bounces, out-of-office replies and other mail no person sent, Incursion's own included (RFC 3834).
 * "Precedence: list" stays welcome: a support address is often a group that forwards here.
 */
const isAutomatic = ({ from, headers }: ForwardableEmailMessage) =>
  !from ||
  from === "<>" ||
  !/^\s*no\b/i.test(headers.get("auto-submitted") ?? "no") ||
  /^\s*(?:bulk|junk|auto_reply)\b/i.test(headers.get("precedence") ?? "");

/** The words of an HTML email, a line per block. A parser, because patterns are slow on hostile input. */
const htmlToText = async (html: string) => {
  let text = "";
  let hidden = 0;
  await new HTMLRewriter()
    .on("style, script, title", {
      element(element) {
        hidden++;
        element.onEndTag(() => void hidden--);
      },
    })
    .on("p, div, br, tr, li, h1, h2, h3, h4, h5, h6", { element: () => void (text += "\n") })
    .on("td, th", { element: () => void (text += " ") })
    .onDocument({ text: (chunk) => void (text += hidden ? "" : chunk.text.replace(/\s+/g, " ")) })
    .transform(new Response(html))
    .arrayBuffer();
  return text.slice(0, MAX_TEXT).split("\n").map(plainText).filter(Boolean).join("\n");
};

/** A refusal reaches the sender as a bounce; automatic mail is dropped in silence, so nothing loops. */
export const receiveEmail = async (message: ForwardableEmailMessage, env: Env) => {
  if (isAutomatic(message)) return;
  const [, a, b, c, d, e, token] = ADDRESS.exec(message.to.toLowerCase()) ?? [];
  const workspaceId = [a, b, c, d, e].join("-");
  if (!token || !(await authStub(env).workspaceExists(workspaceId))) return message.setReject("No such address.");
  if (message.rawSize > MAX_HOOK_BYTES)
    return message.setReject("This email is over 1 MB. Send it again without attachments.");
  const email = await PostalMime.parse(message.raw).catch(() => null);
  if (!email) return message.setReject("This email could not be read.");
  const sender = email.from?.address ? `${email.from.name} <${email.from.address}>`.trim() : message.from;
  const text = email.text ?? (await htmlToText(email.html ?? ""));
  const result = await workspaceStub(env, workspaceId).receiveInbound(null, token, {
    title: email.subject?.trim() || "(no subject)",
    description: `From: ${sender}\n${text.trim()}`,
  });
  if (result.ok) return;
  message.setReject(
    result.status === 429
      ? "This project has received too many requests. Try again in an hour."
      : "This address does not accept email any more."
  );
};
