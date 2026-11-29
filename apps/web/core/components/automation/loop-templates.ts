// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Loops: ready-made automation rules, and the schedule helpers they share with the rule builder.
// A scheduled trigger is stored in UTC ({ event: "schedule", every, minute, weekday }; see
// apps/edge/src/workspace/sync/automation.ts); people pick a time in their own time zone.

type TJson = Record<string, unknown>;
export type TLoopDraft = { name: string; trigger: TJson; conditions: TJson[]; actions: TJson[] };
export type TEvery = "day" | "week";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A local time (minutes after midnight) and weekday, as the UTC trigger the server runs. */
export const toUtcSchedule = (every: TEvery, localMinute: number, localWeekday = 1, now = new Date()): TJson => {
  const at = new Date(now);
  at.setHours(Math.floor(localMinute / 60), localMinute % 60, 0, 0);
  if (every === "week") at.setDate(at.getDate() + ((localWeekday - at.getDay() + 7) % 7));
  const minute = at.getUTCHours() * 60 + at.getUTCMinutes();
  return every === "week"
    ? { event: "schedule", every, minute, weekday: at.getUTCDay() }
    : { event: "schedule", every, minute };
};

/** The schedule in the reader's time zone, e.g. "Every Monday at 09:00". */
export const describeSchedule = (trigger: TJson) => {
  const weekly = trigger.every === "week";
  // 2026-01-04 is a Sunday, so adding the weekday lands on that UTC weekday.
  const at = new Date(
    Date.UTC(2026, 0, 4 + (weekly ? Number(trigger.weekday ?? 1) : 0)) + Number(trigger.minute ?? 0) * 60_000
  );
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return weekly ? `Every ${WEEKDAYS[at.getDay()]} at ${time}` : `Every day at ${time}`;
};

export const LOOP_CATEGORIES = ["Bugs", "Chores", "Engineering", "Triage", "Reporting", "Security", "Support"] as const;

export type TLoopTemplate = {
  id: string;
  category: (typeof LOOP_CATEGORIES)[number];
  title: string;
  description: string;
  build: (me: string) => TLoopDraft;
};

export const LOOP_TEMPLATES: TLoopTemplate[] = [
  {
    id: "bug-triage",
    category: "Bugs",
    title: "Bug triage",
    description: "When work with a “bug” label is created, make it high priority, assign it to you and say so.",
    build: (me) => ({
      name: "Bug triage",
      trigger: { event: "work_item_created" },
      conditions: [{ type: "label_name", value: "bug" }],
      actions: [
        { action: "set_priority", value: "high" },
        { action: "assign", user_id: me },
        { action: "add_comment", comment: "Bug received and triaged. We will look at it soon." },
      ],
    }),
  },
  {
    id: "bug-fixed",
    category: "Bugs",
    title: "Tell me when a bug is fixed",
    description: "When a bug is completed, notify you and thank the reporter in a comment.",
    build: (me) => ({
      name: "Tell me when a bug is fixed",
      trigger: { event: "state_changed", to_state_group: "completed" },
      conditions: [{ type: "label_name", value: "bug" }],
      actions: [
        { action: "notify", user_id: me, message: "A bug was fixed" },
        { action: "add_comment", comment: "Fixed. Thanks for reporting it!" },
      ],
    }),
  },
  {
    id: "claim-due-soon",
    category: "Chores",
    title: "Nobody owns work due soon",
    description: "Every morning, assign you any open work due in the next 3 days that has no assignee.",
    build: (me) => ({
      name: "Nobody owns work due soon",
      trigger: toUtcSchedule("day", 8 * 60),
      conditions: [{ type: "unassigned" }, { type: "due_within_days", value: 3 }],
      actions: [{ action: "assign", user_id: me }],
    }),
  },
  {
    id: "due-soon-reminder",
    category: "Chores",
    title: "Due soon reminder",
    description: "Every morning, notify you about open work due in the next 2 days.",
    build: (me) => ({
      name: "Due soon reminder",
      trigger: toUtcSchedule("day", 8 * 60),
      conditions: [{ type: "due_within_days", value: 2 }],
      actions: [{ action: "notify", user_id: me, message: "Due in the next 2 days" }],
    }),
  },
  {
    id: "overdue-nudge",
    category: "Reporting",
    title: "Overdue nudge",
    description: "Every morning, mark work past its target date urgent and leave a comment.",
    build: () => ({
      name: "Overdue nudge",
      trigger: toUtcSchedule("day", 9 * 60),
      conditions: [{ type: "overdue" }],
      actions: [
        { action: "set_priority", value: "urgent" },
        { action: "add_comment", comment: "This is past its target date. Is the date still right?" },
      ],
    }),
  },
  {
    id: "stale-check",
    category: "Reporting",
    title: "Stale work check",
    description: "Every Monday, ask about started work nobody has touched for two weeks, and tell you.",
    build: (me) => ({
      name: "Stale work check",
      trigger: toUtcSchedule("week", 9 * 60, 1),
      conditions: [
        { type: "state_group", value: "started" },
        { type: "not_updated_for_days", value: 14 },
      ],
      actions: [
        { action: "add_comment", comment: "No update for two weeks. Still on track?" },
        { action: "notify", user_id: me, message: "Started work with no update for two weeks" },
      ],
    }),
  },
  {
    id: "close-parent",
    category: "Engineering",
    title: "Close the parent when sub-items are done",
    description: "When the last sub-item is completed, complete its parent and say why.",
    build: () => ({
      name: "Close the parent when sub-items are done",
      trigger: { event: "state_changed", to_state_group: "completed" },
      conditions: [{ type: "all_siblings_done" }],
      actions: [
        { action: "set_parent_state", state_group: "completed" },
        { action: "add_comment", target: "parent", comment: "All sub-items are done." },
      ],
    }),
  },
  {
    id: "security-alert",
    category: "Security",
    title: "Security alerts",
    description: "When work with a “security” label is created, make it urgent and notify you at once.",
    build: (me) => ({
      name: "Security alerts",
      trigger: { event: "work_item_created" },
      conditions: [{ type: "label_name", value: "security" }],
      actions: [
        { action: "set_priority", value: "urgent" },
        { action: "notify", user_id: me, message: "Security issue reported" },
      ],
    }),
  },
  {
    id: "unassigned-urgent",
    category: "Triage",
    title: "Nobody owns urgent work",
    description: "Every morning, assign you any urgent work that has no owner.",
    build: (me) => ({
      name: "Nobody owns urgent work",
      trigger: toUtcSchedule("day", 9 * 60),
      conditions: [{ type: "priority", value: "urgent" }, { type: "unassigned" }],
      actions: [{ action: "assign", user_id: me }],
    }),
  },
  {
    id: "reopen-on-comment",
    category: "Support",
    title: "Reopen on a new comment",
    description: "When someone comments on completed work, move it back to started.",
    build: () => ({
      name: "Reopen on a new comment",
      trigger: { event: "comment_added" },
      conditions: [{ type: "state_group", value: "completed" }],
      actions: [{ action: "set_state", value: "started" }],
    }),
  },
  {
    id: "urgent-to-me",
    category: "Triage",
    title: "Urgent work comes to me",
    description: "When urgent work is created, assign it to you.",
    build: (me) => ({
      name: "Urgent work comes to me",
      trigger: { event: "work_item_created" },
      conditions: [{ type: "priority", value: "urgent" }],
      actions: [{ action: "assign", user_id: me }],
    }),
  },
  {
    id: "new-work-alert",
    category: "Triage",
    title: "Tell me about new work",
    description: "Send you a notification for every new work item in the project.",
    build: (me) => ({
      name: "Tell me about new work",
      trigger: { event: "work_item_created" },
      conditions: [],
      actions: [{ action: "notify", user_id: me, message: "New work item" }],
    }),
  },
];
