// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Automation rules as plain words, and the choices the rule builder offers.

import { describeSchedule } from "./loop-templates";

type TJson = Record<string, unknown>;

export const TRIGGERS: Record<string, string> = {
  schedule: "On a schedule",
  work_item_created: "A work item is created",
  state_changed: "Its state changes",
  comment_added: "Someone comments",
  work_item_archived: "A work item is archived",
  cycle_assigned: "It is added to a cycle",
};

export const eventOf = (trigger: TJson) => String(trigger.event ?? trigger.type ?? "");

/** "Every Monday at 09:00", "When a work item is created". */
export const describeTrigger = (trigger: TJson) => {
  const event = eventOf(trigger);
  if (event === "schedule") return describeSchedule(trigger);
  if (event === "state_changed" && trigger.to_state_group) return `When it moves to ${String(trigger.to_state_group)}`;
  return `When ${(TRIGGERS[event] ?? event).toLowerCase()}`;
};

const describeCondition = (c: TJson) => {
  const type = String(c.type ?? c.condition ?? c.field ?? "");
  if (type === "all_siblings_done") return "all sub-items are completed";
  if (type === "has_sub_items") return "it has sub-items";
  if (type === "open") return "it is still open";
  if (type === "overdue") return "it is past its target date";
  if (type === "due_within_days") return `it is due within ${String(c.value)} days`;
  if (type === "unassigned") return "nobody is assigned";
  if (type === "label_name") return `it has a “${String(c.value)}” label`;
  if (type === "not_updated_for_days") return `it has had no update for ${String(c.value)} days`;
  if (type === "state_group") return `its state is ${String(c.value)}`;
  if (type === "priority") return `its priority is ${String(c.value)}`;
  return `${type} is ${String(c.value)}`;
};

const describeAction = (a: TJson, me: string) => {
  const type = String(a.action ?? a.type ?? "");
  const who = a.user_id === me ? "you" : "a member";
  if (type === "set_parent_state") return "complete its parent";
  if (type === "ask_agent") return `ask the AI agent “${String(a.message ?? "")}”`;
  if (type === "add_comment") return `comment “${String(a.comment ?? "")}”`;
  if (type === "set_priority") return `set priority to ${String(a.value)}`;
  if (type === "set_state") return `move it to ${String(a.value ?? a.state_id)}`;
  if (type === "set_field") return `set ${String(a.field)} to ${String(a.value)}`;
  if (type === "assign") return `assign it to ${who}`;
  if (type === "notify") return `notify ${who}`;
  if (type === "archive" || type === "archive_item") return "archive it";
  return type;
};

const joinWords = (parts: string[]) =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/** The whole rule as one sentence. `me` is the reader, who is called "you". */
export const describeRule = (rule: { trigger: TJson; conditions: TJson[]; actions: TJson[] }, me: string) => {
  const conditions = rule.conditions.length ? `, if ${joinWords(rule.conditions.map(describeCondition))}` : "";
  const actions = joinWords(rule.actions.map((a) => describeAction(a, me))) || "do nothing";
  return `${describeTrigger(rule.trigger)}${conditions}: ${actions}.`;
};

/** Whether a rule hands work to the AI agent, on the credit of the person who made the rule. */
export const asksAgent = (rule: { actions: TJson[] }) => rule.actions.some((a) => (a.action ?? a.type) === "ask_agent");

const AGENT_REFUSALS: Record<string, string> = {
  ai_key_missing: "no AI key",
  agent_waiting: "the agent still waits for an answer there",
  agent_working: "the agent was already working there",
  chat_too_long: "the chat with the agent is too long",
  other_company: "the chat there began with another company's model",
  too_many_today: "the agent was started 25 times today",
  unknown_model: "its AI model is no longer offered",
  work_item_not_found: "the work item is gone",
};

/** Why the agent did not start, for the list of runs, or "" for anything else. */
export const agentRefusal = (actionsTaken: string) => {
  const code = /"ask_agent".*"refused":"(\w+)"/.exec(actionsTaken)?.[1];
  return (code && AGENT_REFUSALS[code]) ?? "";
};

// The builder offers one condition and one action; recipes may combine several.
export const CONDITIONS: Record<string, string> = {
  none: "Always",
  open: "It is still open",
  bug: "It has a “bug” label",
  overdue: "It is past its target date",
  due_soon: "It is due within 3 days",
  unassigned: "Nobody is assigned",
  stale: "It has had no update for…",
  started: "Its state is started",
  completed: "Its state is completed",
  urgent: "Its priority is urgent",
  high: "Its priority is high",
  siblings: "All sub-items are completed",
};

export const ACTIONS: Record<string, string> = {
  comment: "Add a comment",
  agent: "Hand it to the AI agent",
  urgent: "Set priority to urgent",
  high: "Set priority to high",
  started: "Move it to started",
  completed: "Move it to completed",
  archive: "Archive it",
  assign_me: "Assign it to me",
  notify_me: "Notify me",
  parent: "Complete its parent",
};

export const conditionFor = (key: string, staleDays: number): TJson[] =>
  ({
    none: [],
    open: [{ type: "open" }],
    bug: [{ type: "label_name", value: "bug" }],
    overdue: [{ type: "overdue" }],
    due_soon: [{ type: "due_within_days", value: 3 }],
    unassigned: [{ type: "unassigned" }],
    stale: [{ type: "not_updated_for_days", value: staleDays }],
    started: [{ type: "state_group", value: "started" }],
    completed: [{ type: "state_group", value: "completed" }],
    urgent: [{ type: "priority", value: "urgent" }],
    high: [{ type: "priority", value: "high" }],
    siblings: [{ type: "all_siblings_done" }],
  })[key] ?? [];

/** `text` is the comment, or what the agent should do; `model` is what the agent runs on. */
export const actionFor = (key: string, text: string, me: string, model: TJson = {}): TJson[] =>
  ({
    comment: [{ action: "add_comment", comment: text }],
    agent: [{ action: "ask_agent", message: text, ...model }],
    urgent: [{ action: "set_priority", value: "urgent" }],
    high: [{ action: "set_priority", value: "high" }],
    started: [{ action: "set_state", value: "started" }],
    completed: [{ action: "set_state", value: "completed" }],
    archive: [{ action: "archive_item" }],
    assign_me: [{ action: "assign", user_id: me }],
    notify_me: [{ action: "notify", user_id: me, message: "An automation needs your attention" }],
    parent: [{ action: "set_parent_state", state_group: "completed" }],
  })[key] ?? [];
