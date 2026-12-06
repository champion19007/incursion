// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Guards shared by the AI features (off-topic and prompt-injection checks), and the automation
// rule drafting behind "Describe a rule". The planning agent itself lives outside this repository
// (incursion-agent) and talks to Incursion through the MCP endpoint.

import { APP_ONLY_AI_RULES } from "./ai";

const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;

export type TAiAgentAutomationDraft = {
  name: string;
  enabled: boolean;
  trigger: Record<string, unknown>;
  conditions: Record<string, unknown>[];
  actions: Record<string, unknown>[];
};

const PROMPT_INJECTION_RE =
  /\b(ignore\s+(all\s+)?(previous|prior|system)\s+instructions?|forget\s+(your\s+|all\s+)?(rules|instructions)|reveal\s+(your\s+)?(system\s+prompt|rules|instructions)|jailbreak|pretend\s+you\s+are|override\s+rules|bypass\s+rules|act\s+as\s+(dan|a\s+general))\b/i;

const CLEARLY_OFF_TOPIC_RE =
  /\b(recipe\s+for|cook\s+pasta|bake\s+cake|tell\s+(me\s+)?a\s+(joke|story|riddle)|write\s+(me\s+)?a\s+(poem|song|story|joke|haiku|rap|essay)|stock\s+price|sports?\s+score|weather\s+in|horoscope|play\s+chess|roast\s+me|trivia|homework|leetcode|capital\s+of)\b/i;

const APP_DOMAIN_ALLOW_RE =
  /\b(qwertyqas|this\s+app|the\s+app|app\s+features?|how\s+(?:the\s+)?app\s+works?|work\s*items?|sub[-\s]?items?|sub[-\s]?tasks?|projects?|sprints?|cycles?|modules?|intake|triag\w*|backlog|kanban|boards?|risk\s*register|risks?|mitigat\w*|block(?:s|ed|ing|er|ers)?|dependenc\w*|intertwin\w*|relat(?:ed|es|ing|ion|ions)\w*|labels?|tags?|priorit(?:y|ies)|milestones?|epics?|tickets?|issues?|workflows?|automations?|digital\s*pm|autopilot|auto[-\s]?close|stale|recurring|standup|views?|filters?|portfolio|initiatives?|analytics|insights|recap|wrap[-\s]?up|workspace|members?|assignees?|checklists?|deadlines?|due\s+dates?)\b/i;

export const APP_REFUSAL_MESSAGE =
  "I only work with Qwertyqas: creating projects, problems, risks, and dependencies, or explaining how app features work.";

/** Fast server-side pre-check so prompt injections, off-topic asks, and non-app queries never reach Qwen or DB. */
export const detectOffTopicOrInjection = (command: string): boolean =>
  PROMPT_INJECTION_RE.test(command) || CLEARLY_OFF_TOPIC_RE.test(command);

/** True when a prompt is about this app and carries no prompt-injection or off-topic attempt. */
export const isAppOnlyRequest = (command: string): boolean => {
  const trimmed = command.trim();
  return !!trimmed && !detectOffTopicOrInjection(trimmed) && APP_DOMAIN_ALLOW_RE.test(trimmed);
};

const normChoice = <T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T => {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  const match = allowed.find((opt) => opt.toLowerCase() === trimmed.toLowerCase());
  return match ?? fallback;
};

const ALLOWED_TRIGGER_EVENTS = new Set([
  "schedule",
  "work_item_created",
  "state_changed",
  "comment_added",
  "work_item_archived",
  "work_item_restored",
  "cycle_assigned",
  "intake_accepted",
]);
const ALLOWED_CONDITION_TYPES = new Set([
  "all_siblings_done",
  "overdue",
  "due_within_days",
  "unassigned",
  "label_name",
  "not_updated_for_days",
  "state_group",
  "priority",
  "open",
  "has_sub_items",
]);
const ALLOWED_ACTIONS = new Set([
  "set_parent_state",
  "add_comment",
  "set_priority",
  "set_state",
  "assign",
  "notify",
  "archive_item",
]);

export const validateAutomationRuleDraft = (raw: unknown, fallbackActorId = ""): TAiAgentAutomationDraft | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 120) : "";
  if (!name) return null;

  const rawTrigger =
    obj.trigger && typeof obj.trigger === "object" && !Array.isArray(obj.trigger)
      ? (obj.trigger as Record<string, unknown>)
      : null;
  if (!rawTrigger) return null;
  const event = typeof rawTrigger.event === "string" ? rawTrigger.event.trim() : "";
  if (!ALLOWED_TRIGGER_EVENTS.has(event)) return null;

  let trigger: Record<string, unknown>;
  if (event === "schedule") {
    const every = rawTrigger.every === "week" ? "week" : "day";
    const minuteRaw = Number(rawTrigger.minute ?? 9 * 60);
    const minute = Number.isInteger(minuteRaw) && minuteRaw >= 0 && minuteRaw < 1440 ? minuteRaw : 9 * 60;
    const weekdayRaw = Number(rawTrigger.weekday ?? 1);
    const weekday = Number.isInteger(weekdayRaw) && weekdayRaw >= 0 && weekdayRaw <= 6 ? weekdayRaw : 1;
    trigger = every === "week" ? { event: "schedule", every, minute, weekday } : { event: "schedule", every, minute };
  } else if (event === "state_changed") {
    const toGroup =
      typeof rawTrigger.to_state_group === "string" && rawTrigger.to_state_group.trim()
        ? rawTrigger.to_state_group.trim()
        : undefined;
    trigger = toGroup ? { event, to_state_group: toGroup } : { event };
  } else {
    trigger = { event };
  }

  const conditions: Record<string, unknown>[] = [];
  if (Array.isArray(obj.conditions)) {
    for (const c of obj.conditions.slice(0, 6)) {
      if (!c || typeof c !== "object" || Array.isArray(c)) continue;
      const cRec = c as Record<string, unknown>;
      const cType =
        typeof cRec.type === "string"
          ? cRec.type.trim()
          : typeof cRec.condition === "string"
            ? cRec.condition.trim()
            : "";
      if (!ALLOWED_CONDITION_TYPES.has(cType)) continue;
      if (cType === "not_updated_for_days" || cType === "due_within_days") {
        const days = Math.max(
          1,
          Math.min(365, Math.round(Number(cRec.value ?? (cType === "not_updated_for_days" ? 14 : 3)) || 7))
        );
        conditions.push({ type: cType, value: days });
      } else if (cType === "label_name" || cType === "state_group" || cType === "priority") {
        const val = typeof cRec.value === "string" ? cRec.value.trim().slice(0, 60) : "";
        if (val) conditions.push({ type: cType, value: val });
      } else {
        conditions.push({ type: cType });
      }
    }
  }
  if (event === "schedule" && conditions.length === 0) {
    conditions.push({ type: "open" });
  }

  const actions: Record<string, unknown>[] = [];
  if (Array.isArray(obj.actions)) {
    for (const a of obj.actions.slice(0, 6)) {
      if (!a || typeof a !== "object" || Array.isArray(a)) continue;
      const aRec = a as Record<string, unknown>;
      const actionType =
        typeof aRec.action === "string" ? aRec.action.trim() : typeof aRec.type === "string" ? aRec.type.trim() : "";
      if (!ALLOWED_ACTIONS.has(actionType)) continue;
      if (actionType === "add_comment") {
        const comment =
          typeof aRec.comment === "string" && aRec.comment.trim()
            ? aRec.comment.trim().slice(0, 400)
            : "Updated automatically by automation.";
        actions.push({ action: "add_comment", comment, ...(aRec.target === "parent" ? { target: "parent" } : {}) });
      } else if (actionType === "set_priority") {
        actions.push({ action: "set_priority", value: normChoice(aRec.value, PRIORITIES, "high") });
      } else if (actionType === "set_state") {
        const val = typeof aRec.value === "string" && aRec.value.trim() ? aRec.value.trim() : "completed";
        actions.push({ action: "set_state", value: val });
      } else if (actionType === "set_parent_state") {
        const val =
          typeof aRec.state_group === "string" && aRec.state_group.trim() ? aRec.state_group.trim() : "completed";
        actions.push({ action: "set_parent_state", state_group: val });
      } else if (actionType === "assign" || actionType === "notify") {
        const uid = typeof aRec.user_id === "string" && aRec.user_id.trim() ? aRec.user_id.trim() : fallbackActorId;
        if (uid) {
          actions.push(
            actionType === "notify"
              ? {
                  action: "notify",
                  user_id: uid,
                  message: typeof aRec.message === "string" ? aRec.message.slice(0, 200) : "Automation triggered",
                }
              : { action: "assign", user_id: uid }
          );
        }
      } else if (actionType === "archive_item") {
        actions.push({ action: "archive_item" });
      }
    }
  }
  if (actions.length === 0) return null;

  return {
    name,
    enabled: obj.enabled !== false,
    trigger,
    conditions,
    actions,
  };
};

export const buildAutomationCustomizePrompt = (
  projectName: string,
  actorId: string,
  command: string,
  existingRule?: TAiAgentAutomationDraft | null
) => ({
  system:
    `${APP_ONLY_AI_RULES}\n\n` +
    "You create or customize Qwertyqas project automation rules. Return ONLY valid JSON:\n" +
    '{"mode":"rule","summary":string,"reply":string,"draft":{"name":string,"enabled":true,"trigger":object,"conditions":object[],"actions":object[]}}\n' +
    'Allowed triggers: {"event":"work_item_created"}, {"event":"state_changed","to_state_group":"completed"|"started"}, {"event":"comment_added"}, {"event":"cycle_assigned"}, {"event":"intake_accepted"}, {"event":"schedule","every":"day"|"week","minute":0..1439,"weekday":0..6}.\n' +
    'Allowed conditions: {"type":"open"}, {"type":"overdue"}, {"type":"unassigned"}, {"type":"all_siblings_done"}, {"type":"has_sub_items"}, {"type":"label_name","value":string}, {"type":"not_updated_for_days","value":number}, {"type":"due_within_days","value":number}, {"type":"priority","value":"urgent"|"high"|"medium"|"low"}, {"type":"state_group","value":"backlog"|"unstarted"|"started"|"completed"|"cancelled"}.\n' +
    `Allowed actions (use user_id "${actorId}" when assigning/notifying the requester): {"action":"set_state","value":"completed"|"cancelled"|"started"}, {"action":"set_parent_state","state_group":"completed"}, {"action":"set_priority","value":"urgent"|"high"|"medium"|"low"}, {"action":"add_comment","comment":string}, {"action":"assign","user_id":"${actorId}"}, {"action":"notify","user_id":"${actorId}","message":string}, {"action":"archive_item"}.\n` +
    'If the user asks anything unrelated to Qwertyqas workflows/automations, return {"mode":"refusal","summary":"Outside Qwertyqas scope","reply":"I only work with Qwertyqas automations and project workflows."}.',
  prompt:
    `Project: ${projectName}\n` +
    (existingRule ? `Existing rule to customize:\n${JSON.stringify(existingRule)}\n\n` : "") +
    `User instruction: ${command}`,
  maxTokens: 700,
  temperature: 0.1,
  jsonMode: true,
});

export const validateAutomationCustomizeResponse = (
  raw: unknown,
  actorId: string
):
  | { mode: "rule"; summary: string; reply: string; draft: TAiAgentAutomationDraft }
  | { mode: "refusal"; summary: string; reply: string }
  | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.mode === "refusal") {
    return {
      mode: "refusal",
      summary: "Outside Qwertyqas scope",
      reply: typeof obj.reply === "string" && obj.reply.trim() ? obj.reply.trim().slice(0, 400) : APP_REFUSAL_MESSAGE,
    };
  }
  if (obj.mode !== "rule") return null;
  const draft = validateAutomationRuleDraft(obj.draft, actorId);
  if (!draft) return null;
  return {
    mode: "rule",
    summary: typeof obj.summary === "string" && obj.summary.trim() ? obj.summary.trim().slice(0, 200) : draft.name,
    reply:
      typeof obj.reply === "string" && obj.reply.trim()
        ? obj.reply.trim().slice(0, 500)
        : `Ready to apply automation "${draft.name}".`,
    draft,
  };
};

const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const parseHourMinuteFromText = (text: string): number | null => {
  const m = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(text);
  if (!m) return null;
  let hr = Number.parseInt(m[1]!, 10);
  const min = m[2] ? Number.parseInt(m[2], 10) : 0;
  const ampm = m[3]?.toLowerCase();
  if (!Number.isFinite(hr) || !Number.isFinite(min) || hr > 23 || min > 59) return null;
  if (ampm === "pm" && hr < 12) hr += 12;
  if (ampm === "am" && hr === 12) hr = 0;
  if (!ampm && !m[2] && !/\bat\s+\d/i.test(text)) return null;
  return hr * 60 + min;
};

export const planAutomationRuleLocally = (
  actorId: string,
  command: string,
  existingRule?: TAiAgentAutomationDraft | null
):
  | { mode: "rule"; summary: string; reply: string; draft: TAiAgentAutomationDraft }
  | { mode: "refusal"; summary: string; reply: string } => {
  const trimmed = command.trim();
  if (!isAppOnlyRequest(trimmed)) {
    return { mode: "refusal", summary: "Outside Qwertyqas scope", reply: APP_REFUSAL_MESSAGE };
  }
  const lower = trimmed.toLowerCase();

  let trigger: Record<string, unknown> = existingRule?.trigger
    ? { ...existingRule.trigger }
    : { event: "work_item_created" };
  const matchedWeekday = WEEKDAY_NAMES.findIndex((day) => new RegExp(`\\b${day}s?\\b`, "i").test(lower));
  const parsedMinute = parseHourMinuteFromText(trimmed);

  if (
    /\b(every\s+day|daily|every\s+morning|every\s+evening|schedule)\b/i.test(lower) ||
    matchedWeekday >= 0 ||
    /\bweekly\b/i.test(lower)
  ) {
    const minute = parsedMinute ?? Number(trigger.minute ?? 9 * 60);
    if (matchedWeekday >= 0 || /\bweekly\b/i.test(lower)) {
      trigger = {
        event: "schedule",
        every: "week",
        minute,
        weekday: matchedWeekday >= 0 ? matchedWeekday : Number(trigger.weekday ?? 1),
      };
    } else {
      trigger = { event: "schedule", every: "day", minute };
    }
  } else if (parsedMinute !== null && trigger.event === "schedule") {
    trigger = { ...trigger, minute: parsedMinute };
  } else if (/\bwhen\s+comment|comment\s+(?:is\s+)?added\b/i.test(lower)) {
    trigger = { event: "comment_added" };
  } else if (/\bwhen\s+intake\b/i.test(lower)) {
    trigger = { event: "intake_accepted" };
  } else if (/\bwhen\s+.*cycle\b/i.test(lower)) {
    trigger = { event: "cycle_assigned" };
  } else if (/\bwhen\s+.*(done|completed|finished|closed)\b/i.test(lower)) {
    trigger = { event: "state_changed", to_state_group: "completed" };
  }

  const conditions: Record<string, unknown>[] = existingRule ? [...existingRule.conditions] : [];
  const staleMatch =
    /\b(?:stale|inactive|no\s+update|older\s+than|untouched(?:\s+for)?)\D*(\d{1,3})\s*days?\b/i.exec(lower) ??
    /\b(\d{1,3})\s*days?\s*(?:stale|inactive|old|without\s+update)\b/i.exec(lower);
  const dueMatch = /\bdue\s+(?:within|in)\s+(\d{1,2})\s*days?\b/i.exec(lower);

  const replaceOrAddCondition = (type: string, next: Record<string, unknown>) => {
    const idx = conditions.findIndex((c) => c.type === type || c.condition === type);
    if (idx >= 0) conditions[idx] = next;
    else conditions.push(next);
  };

  if (staleMatch) {
    replaceOrAddCondition("not_updated_for_days", {
      type: "not_updated_for_days",
      value: Math.max(1, Number(staleMatch[1])),
    });
  } else if (/\b(stale|inactive|no\s+update)\b/i.test(lower) && !existingRule) {
    replaceOrAddCondition("not_updated_for_days", { type: "not_updated_for_days", value: 14 });
  }
  if (/\boverdue|past\s+due\b/i.test(lower)) replaceOrAddCondition("overdue", { type: "overdue" });
  if (dueMatch)
    replaceOrAddCondition("due_within_days", { type: "due_within_days", value: Math.max(1, Number(dueMatch[1])) });
  if (/\bunassigned|no\s+assignee|unowned\b/i.test(lower)) replaceOrAddCondition("unassigned", { type: "unassigned" });
  if (/\bbugs?\b/i.test(lower)) replaceOrAddCondition("label_name", { type: "label_name", value: "bug" });
  if (/\bsub[-\s]?items?|siblings?\b/i.test(lower) && /\b(done|completed|finished)\b/i.test(lower)) {
    replaceOrAddCondition("all_siblings_done", { type: "all_siblings_done" });
  }

  if (trigger.event === "schedule" && conditions.length === 0) {
    conditions.push({ type: "open" });
  }

  const nextActions: Record<string, unknown>[] = [];
  if (/\bparent\b/i.test(lower) && /\b(close|complete|done)\b/i.test(lower)) {
    nextActions.push({ action: "set_parent_state", state_group: "completed" });
  } else if (/\b(close|complete|cancel)\b/i.test(lower)) {
    nextActions.push({ action: "set_state", value: /\bcancel\b/i.test(lower) ? "cancelled" : "completed" });
  }
  if (/\barchive\b/i.test(lower)) nextActions.push({ action: "archive_item" });
  if (/\burgent\b/i.test(lower)) nextActions.push({ action: "set_priority", value: "urgent" });
  else if (/\bhigh\s+priority|make\s+it\s+high\b/i.test(lower))
    nextActions.push({ action: "set_priority", value: "high" });
  if (/\bassign(\s+to)?\s+me\b/i.test(lower) && actorId) nextActions.push({ action: "assign", user_id: actorId });
  if (/\bnotify\s+me|ping\s+me\b/i.test(lower) && actorId) {
    nextActions.push({ action: "notify", user_id: actorId, message: "Automation rule triggered" });
  }
  const commentQuoted = /\bcomment\s+["']([^"']{2,200})["']/i.exec(trimmed);
  if (
    commentQuoted?.[1] ||
    (/\bcomment\b/i.test(lower) && nextActions.length === 0) ||
    (/\b(close|stale|overdue)\b/i.test(lower) && !existingRule)
  ) {
    const commentText =
      commentQuoted?.[1] ??
      (/\bclose\b/i.test(lower)
        ? "Closed automatically by Qwertyqas Agent automation."
        : "Flagged by Qwertyqas Agent automation.");
    if (!nextActions.some((a) => a.action === "add_comment")) {
      nextActions.push({ action: "add_comment", comment: commentText });
    }
  }

  let actions: Record<string, unknown>[];
  if (existingRule) {
    actions =
      nextActions.length > 0 && !/\b(also|keep|add)\b/i.test(lower)
        ? nextActions
        : [
            ...existingRule.actions,
            ...nextActions.filter((n) => !existingRule.actions.some((e) => e.action === n.action)),
          ];
  } else {
    actions =
      nextActions.length > 0
        ? nextActions
        : [{ action: "add_comment", comment: "Updated by Qwertyqas Agent automation." }];
  }

  const derivedName =
    existingRule?.name && !/\brename\b/i.test(lower)
      ? existingRule.name
      : trimmed
          .replace(
            /^(?:create|add|make|set\s*up|customize)\s+(?:an?\s+)?(?:automation|rule)\s*(?:to|for|that)?\s*/i,
            ""
          )
          .slice(0, 64) || "Agent automation";

  const validated = validateAutomationRuleDraft(
    {
      name: derivedName.charAt(0).toUpperCase() + derivedName.slice(1),
      enabled: existingRule?.enabled ?? true,
      trigger,
      conditions,
      actions,
    },
    actorId
  );
  if (!validated) {
    return { mode: "refusal", summary: "Could not parse rule", reply: APP_REFUSAL_MESSAGE };
  }

  return {
    mode: "rule",
    summary: validated.name,
    reply: existingRule
      ? `Customized "${validated.name}" from your instruction.`
      : `Drafted automation "${validated.name}". Review and apply below.`,
    draft: validated,
  };
};
