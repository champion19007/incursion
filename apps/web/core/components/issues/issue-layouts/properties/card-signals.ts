/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// What a board or list card signals at a glance: open blockers, and how long a started item has
// gone without an update.

import type { TIssue, TIssueRelation } from "@incursion/types";

const CLOSED = new Set(["completed", "cancelled"]);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Unknown state counts as open: better to show a blocker than to hide one. */
const isOpen = (group: string | null | undefined) => !CLOSED.has(group ?? "");

/** Blockers still in the way, and how many open items this one holds up. */
export const openBlockers = (
  relations: Partial<TIssueRelation> | undefined,
  groupOf: (item: TIssue) => string | null | undefined
) => ({
  blockedBy: (relations?.blocked_by ?? []).filter((item) => isOpen(groupOf(item))),
  blocks: (relations?.blocking ?? []).filter((item) => isOpen(groupOf(item))).length,
});

// Literal class names so Tailwind generates them.
const STALE_STEPS = [
  { days: 28, className: "opacity-55" },
  { days: 14, className: "opacity-70" },
  { days: 7, className: "opacity-85" },
] as const;

/** A started item untouched for a week or more fades further the longer it waits. */
export const staleness = (group: string | null | undefined, updatedAt: string | null | undefined, now = Date.now()) => {
  if (group !== "started" || !updatedAt) return undefined;
  const days = Math.floor((now - new Date(updatedAt).getTime()) / DAY_MS);
  const step = STALE_STEPS.find((candidate) => days >= candidate.days);
  return step && { days, className: step.className, title: `No update for ${days} days` };
};
