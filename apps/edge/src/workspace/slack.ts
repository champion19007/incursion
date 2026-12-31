// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Slack connections: a project's new work items, status changes and comments posted to a channel
// through a Slack incoming webhook.
// - The webhook address is a secret (anyone holding it can post). It is kept in the server-only
//   integration_secrets table, encrypted with a key derived from SESSION_SECRET and bound to the
//   connection, so the synced copy, operation log and backups hold nothing usable.
// - Only hooks.slack.com addresses are accepted, so a connection cannot make the server call
//   anywhere else.

import type { TSqlLike } from "@incursion/edge-sync";
import type { TKeyEnv } from "../keys";
import { seal, unseal } from "../seal";
import type { TCommittedOp } from "./sync/types";

export const SLACK_URL = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/-]{10,200}$/;
const DISCORD_URL = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{5,30}\/[A-Za-z0-9_-]{20,100}$/;
// Teams' Workflows app; the older webhook.office.com addresses stopped working in May 2026.
const TEAMS_URL =
  /^https:\/\/[a-z0-9.-]+\.environment\.api\.powerplatform\.com(:443)?\/powerautomate\/[\w/-]{10,300}\/triggers\/manual\/paths\/invoke\?[\w=&%./~-]{10,500}$/;

const MAX_DISCORD_CHARS = 2000;

/** A chat connection's address: Slack, Discord or Microsoft Teams incoming webhooks. */
export const isChatUrl = (url: string) => SLACK_URL.test(url) || DISCORD_URL.test(url) || TEAMS_URL.test(url);

/** Slack's links as Markdown ones. Brackets people typed are escaped, so that a title cannot make a link of its own. */
const toMarkdown = (text: string) => text.replaceAll(/[[\]\\]/g, "\\$&").replaceAll(/<([^|>]+)\|([^>]+)>/g, "[$2]($1)");

/**
 * Where and what to post for one message. Discord and Teams take Markdown links; Teams in an
 * Adaptive Card, a text block a line. Discord also takes Slack's format, but would then alert
 * everyone when a title says @everyone: only its own format can turn that off.
 */
export const chatRequest = (url: string, text: string): { url: string; body: string } | null => {
  if (SLACK_URL.test(url)) return { url, body: JSON.stringify({ text }) };
  if (DISCORD_URL.test(url)) {
    const content = toMarkdown(text)
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&")
      .slice(0, MAX_DISCORD_CHARS);
    return { url, body: JSON.stringify({ content, allowed_mentions: { parse: [] } }) };
  }
  if (TEAMS_URL.test(url)) {
    const body = toMarkdown(text)
      .split("\n")
      .map((line) => ({ type: "TextBlock", text: line, wrap: true }));
    const card = {
      $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
      type: "AdaptiveCard",
      version: "1.2",
      body,
    };
    const attachments = [{ contentType: "application/vnd.microsoft.card.adaptive", content: card }];
    return { url, body: JSON.stringify({ type: "message", attachments }) };
  }
  return null;
};
const MAX_EXCERPT = 200;

/** Encrypts a webhook address for one connection (see seal.ts). */
export const sealSlackUrl = (env: TKeyEnv, integrationId: string, url: string) =>
  seal(env, "slack-webhook:v1", integrationId, url);

export const openSlackUrl = (env: TKeyEnv, integrationId: string, sealed: string) =>
  unseal(env, "slack-webhook:v1", integrationId, sealed);

// Messages

/** Slack's mrkdwn needs only these three escaped. */
export const slackEscape = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const plainText = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();

/** Whether an operation is one a channel hears about. */
export const isSlackWorthy = (op: TCommittedOp) =>
  (op.entity === "work_item" && (op.type === "create" || (op.type === "update" && "state_id" in op.fields))) ||
  (op.entity === "comment" && op.type === "create");

const first = (sql: TSqlLike, query: string, ...bindings: unknown[]) =>
  sql.exec(query, ...bindings).toArray()[0] as Record<string, unknown> | undefined;

/** One line per operation, keyed by project; operations on rows since deleted are skipped. */
export const slackLines = (sql: TSqlLike, ops: TCommittedOp[], appOrigin: string, workspaceSlug: string) => {
  const lines = new Map<string, string[]>();
  for (const op of ops.filter(isSlackWorthy)) {
    const itemId = op.entity === "comment" ? String(op.fields.work_item_id ?? "") : op.entityId;
    const item = first(
      sql,
      `SELECT w.name, w.sequence_id, p.identifier, s.name AS state FROM work_items w
       JOIN projects p ON p.id = w.project_id LEFT JOIN states s ON s.id = w.state_id WHERE w.id = ?`,
      itemId
    );
    if (!item || !op.projectId) continue;
    const actor = String(
      first(sql, "SELECT display_name FROM members WHERE user_id = ?", op.actorId)?.display_name ?? "Someone"
    );
    const reference = `${String(item.identifier)}-${String(item.sequence_id)}`;
    const url = `${appOrigin}/${workspaceSlug}/browse/${reference}`;
    const link = `<${url}|${slackEscape(`${reference} ${String(item.name)}`)}>`;
    const who = `*${slackEscape(actor)}*`;
    let line: string;
    if (op.entity === "comment") {
      const body = plainText(String(op.fields.body_html ?? ""));
      const excerpt = body.length > MAX_EXCERPT ? `${body.slice(0, MAX_EXCERPT)}…` : body;
      line = `${who} commented on ${link}: ${slackEscape(excerpt)}`;
    } else if (op.type === "create") {
      line = `${who} created ${link}`;
    } else {
      line = `${who} moved ${link} to *${slackEscape(String(item.state ?? "no state"))}*`;
    }
    lines.set(op.projectId, [...(lines.get(op.projectId) ?? []), line]);
  }
  return lines;
};
