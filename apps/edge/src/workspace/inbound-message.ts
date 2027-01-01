// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What a POST to a project's inbound address asks for (workspace-do.ts receiveInbound). Its shapes:
// - { title, description, priority }, as Zapier, Make, forms and our own email send it. Datadog sends it
//   too, from the payload our setup steps give (web: integrations/guides.ts), with its alert_transition;
// - PagerDuty's own: { event: { event_type, data: incident } };
// - Sentry's own: { action, data: { issue | event | error } } from an integration, with the title
//   inside, or { message, culprit, url, event } from its older webhooks plugin.

const PRIORITIES = new Set(["urgent", "high", "medium", "low", "none"]);
const SENTRY_LEVELS: Record<string, string> = { fatal: "urgent", error: "high", warning: "medium", info: "low" };
/** How PagerDuty and Datadog name priorities, unless a team renamed them. */
const ALERT_PRIORITIES: Record<string, string> = { P1: "urgent", P2: "high", P3: "medium", P4: "low", P5: "low" };
/** Datadog's news about an alert it already sent: over, or still going. */
const DATADOG_REPEAT = /^re-|^renotify|recovered/i;
/** Sentry also posts when an issue is resolved, assigned or archived; only these ask for work. */
const SENTRY_NEW = new Set(["created", "triggered", "critical", "warning"]);

const record = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
/** The first of these that is text with something in it. */
const textOf = (...values: unknown[]) =>
  values.find((value): value is string => typeof value === "string" && value.trim() !== "")?.trim() ?? "";

export type TInboundMessage = { title: string; text: string; priority: string };

/** A new PagerDuty incident. Acknowledged, resolved and the rest, and its test event, ask for no work. */
const fromPagerDuty = (event: Record<string, unknown>): TInboundMessage | null => {
  const incident = record(event.data);
  if (event.event_type !== "incident.triggered" || !incident) return null;
  const urgency = incident.urgency === "high" || incident.urgency === "low" ? incident.urgency : "none";
  return {
    title: textOf(incident.title).slice(0, 255),
    text: [textOf(record(incident.service)?.summary), textOf(incident.html_url)].filter(Boolean).join("\n"),
    priority: ALERT_PRIORITIES[String(record(incident.priority)?.summary)] ?? urgency,
  };
};

/** The work item asked for (its title empty when there is none), or null for news that needs no work item. */
export const readInbound = (input: Record<string, unknown>): TInboundMessage | null => {
  const event = record(input.event);
  if (event && typeof event.event_type === "string") return fromPagerDuty(event);
  if (DATADOG_REPEAT.test(textOf(input.alert_transition))) return null;
  const data = record(input.data);
  const sentry = record(data?.issue) ?? record(data?.event) ?? record(data?.error) ?? event;
  const fromSentry = sentry ?? record(data?.metric_alert);
  if (data && fromSentry && !SENTRY_NEW.has(String(input.action))) return null;
  const details = [
    sentry?.culprit ?? input.culprit,
    data?.description_text,
    sentry?.web_url ?? data?.web_url ?? input.url,
  ];
  const level = SENTRY_LEVELS[String(sentry?.level ?? input.level)] ?? "none";
  return {
    title: textOf(input.title, input.name, sentry?.title, data?.description_title, input.message).slice(0, 255),
    text: (
      textOf(input.description, input.body) ||
      details
        .map((detail) => textOf(detail))
        .filter(Boolean)
        .join("\n")
    ).slice(0, 20_000),
    priority: PRIORITIES.has(String(input.priority))
      ? String(input.priority)
      : (ALERT_PRIORITIES[String(input.priority)] ?? level),
  };
};
