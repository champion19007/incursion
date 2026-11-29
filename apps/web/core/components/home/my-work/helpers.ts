/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Home > My work: the filtering, grouping and sorting behind its panels, kept free of React and
// stores so they can be tested on their own.

/** The fields of a work item the panels use (TIssue has them all). */
export type TMyWorkItem = {
  id: string;
  name: string;
  project_id: string | null;
  sequence_id: number;
  state_id: string | null;
  state__group?: string | null;
  target_date: string | null;
};

// ---------------------------------------------------------------- my open work

export type TOpenWorkFilter = "todo_and_started" | "started" | "open";

export const OPEN_WORK_FILTERS: { key: TOpenWorkFilter; label: string }[] = [
  { key: "todo_and_started", label: "To do and in progress" },
  { key: "started", label: "In progress" },
  { key: "open", label: "Everything open" },
];

/** State groups in the order the panel shows them: what is moving first. */
const OPEN_GROUPS = ["started", "unstarted", "backlog"] as const;
type TOpenGroup = (typeof OPEN_GROUPS)[number];

const GROUPS_IN: Record<TOpenWorkFilter, readonly TOpenGroup[]> = {
  todo_and_started: ["started", "unstarted"],
  started: ["started"],
  open: OPEN_GROUPS,
};

export const OPEN_GROUP_LABELS: Record<TOpenGroup, string> = {
  started: "In progress",
  unstarted: "To do",
  backlog: "Backlog",
};

const isOpen = (group: string | null | undefined) => OPEN_GROUPS.includes(group as TOpenGroup);

/** The filter's work items by state group, in panel order, leaving out empty groups. */
export const groupOpenWork = <T extends TMyWorkItem>(
  items: T[],
  filter: TOpenWorkFilter,
  groupOf: (item: T) => string | null | undefined = (item) => item.state__group
) =>
  GROUPS_IN[filter]
    .map((group) => ({
      group,
      label: OPEN_GROUP_LABELS[group],
      items: items.filter((item) => groupOf(item) === group),
    }))
    .filter((entry) => entry.items.length > 0);

// ---------------------------------------------------------------- upcoming due dates

export type TDueRange = "7" | "30" | "all";

export const DUE_RANGES: { key: TDueRange; label: string }[] = [
  { key: "7", label: "Next 7 days" },
  { key: "30", label: "Next 30 days" },
  { key: "all", label: "Everything" },
];

/** A date as YYYY-MM-DD in the browser's time zone (target dates are stored that way). */
export const localDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/**
 * Open work items with a due date inside the range, soonest first. Overdue items are always in,
 * since they are the most pressing.
 */
export const upcomingDue = <T extends TMyWorkItem>(
  items: T[],
  range: TDueRange,
  now: Date,
  groupOf: (item: T) => string | null | undefined = (item) => item.state__group
) => {
  const last = range === "all" ? undefined : localDay(addDays(now, Number(range)));
  return (
    items
      .filter((item) => item.target_date && isOpen(groupOf(item)) && (!last || item.target_date <= last))
      // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
      .sort((a, b) => a.target_date!.localeCompare(b.target_date!) || a.sequence_id - b.sequence_id)
  );
};

/** Due before today. */
export const isOverdue = (targetDate: string | null | undefined, now: Date) =>
  !!targetDate && targetDate < localDay(now);

// ---------------------------------------------------------------- activity

export type TActivityTab = "all" | "comments" | "mentions";

export const ACTIVITY_TABS: { key: TActivityTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "comments", label: "Comments" },
  { key: "mentions", label: "Mentions" },
];

/** The fields of a notification the feed uses (TNotification has them all). */
export type TActivityEntry = {
  id: string;
  created_at: string | undefined;
  is_mentioned_notification: boolean | undefined;
  data: { issue_activity: { field: string | undefined } } | undefined;
};

/** Every entry once, newest first. */
export const mergeActivity = <T extends TActivityEntry>(...lists: T[][]) => {
  const byId = new Map(lists.flat().map((entry) => [entry.id, entry]));
  // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
  return [...byId.values()].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
};

export const filterActivity = <T extends TActivityEntry>(entries: T[], tab: TActivityTab) =>
  entries.filter((entry) =>
    tab === "mentions"
      ? entry.is_mentioned_notification
      : tab === "comments"
        ? entry.data?.issue_activity.field === "comment"
        : true
  );

/** "Today", "Yesterday" or a short date, for the day `date` falls on in the browser's time zone. */
export const dayLabel = (date: Date, now: Date) => {
  const day = localDay(date);
  if (day === localDay(now)) return "Today";
  if (day === localDay(addDays(now, -1))) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
};

/** Entries (already in order) under one heading per day. */
export const groupByDay = <T extends TActivityEntry>(entries: T[], now: Date) => {
  const groups: { label: string; entries: T[] }[] = [];
  for (const entry of entries) {
    const label = entry.created_at ? dayLabel(new Date(entry.created_at), now) : "Earlier";
    const last = groups[groups.length - 1];
    if (last?.label === label) last.entries.push(entry);
    else groups.push({ label, entries: [entry] });
  }
  return groups;
};
