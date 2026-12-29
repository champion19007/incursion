/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observable, runInAction } from "mobx";
import { useParams } from "next/navigation";
import { EIssueServiceType } from "@plane/types";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";

/**
 * The work item that keyboard actions (S state, P priority, A assignee, I assign to me, L labels...)
 * apply to when it is not open on its own page: the row or card last pointed at in a list or board,
 * as in Linear. Kept after the pointer leaves, so moving into the picker an action opens keeps it.
 */
const pointed = observable.box<string | null>(null);

/** The work item under the mouse, which shortcuts act on. */
export const pointedWorkItem = () => pointed.get();

/** Remembers which work item is under the mouse. */
export const pointAtWorkItem = (workItemId: string | null) => {
  if (pointed.get() !== workItemId) runInAction(() => pointed.set(workItemId));
};

/** The work item keyboard actions apply to: its own page, else the open peek, else the row last pointed at. */
export const useTargetWorkItemId = (): string | null => {
  const { workItem } = useParams();
  const {
    issue: { getIssueIdByIdentifier },
    peekIssue,
  } = useIssueDetail(EIssueServiceType.ISSUES);
  if (workItem) return getIssueIdByIdentifier(workItem.toString()) ?? null;
  return peekIssue?.issueId ?? pointedWorkItem();
};

// J/K, Enter, X (as in Linear)

const ROW_ID = /^issue-[0-9a-f-]{36}$/;

/** The work item rows and cards on screen, top to bottom. */
const visibleRows = () =>
  [...document.querySelectorAll<HTMLElement>('[id^="issue-"]')].filter(
    (element) => ROW_ID.test(element.id) && element.offsetParent !== null
  );

const pointedRow = () => {
  const id = pointed.get();
  return id ? document.getElementById(`issue-${id}`) : null;
};

/** Moves the keyboard highlight to the next (1) or previous (-1) work item; false when there are none. */
export const moveWorkItemFocus = (delta: 1 | -1): boolean => {
  const rows = visibleRows();
  if (rows.length === 0) return false;
  const current = rows.findIndex((row) => row.id === `issue-${pointed.get()}`);
  const next =
    rows[current === -1 ? (delta > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, current + delta))]!;
  for (const row of document.querySelectorAll("[data-keyboard-focus]")) row.removeAttribute("data-keyboard-focus");
  next.setAttribute("data-keyboard-focus", "true");
  next.scrollIntoView({ block: "nearest" });
  pointAtWorkItem(next.id.slice("issue-".length));
  return true;
};

/** Enter: opens the highlighted work item the way a click does (the peek, or its page). */
export const openPointedWorkItem = (): boolean => {
  const row = pointedRow();
  const link = row?.matches("a") ? row : row?.querySelector<HTMLElement>("a");
  link?.click();
  return !!link;
};

/** X: ticks or unticks the highlighted work item for bulk actions. */
export const togglePointedSelection = (): boolean => {
  const box = pointedRow()?.querySelector<HTMLElement>('input[type="checkbox"]');
  box?.click();
  return !!box;
};
