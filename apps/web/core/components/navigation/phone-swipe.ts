// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What a sideways swipe means on a phone. Only the decisions: use-phone-swipe.ts moves the page.

import { phoneParent } from "./phone-tabs";

/** -1: what comes in is on the left (the finger goes right). 1: it is on the right. */
export type TSide = -1 | 1;

/** Starts this close to the screen's edge are the browser's own back and forward swipes. */
const EDGE = 24;
export const startsAtEdge = (x: number, width: number) => x < EDGE || x > width - EDGE;

/** What a finger is doing once it has moved far enough to tell. */
export const directionOf = (dx: number, dy: number): "sideways" | "other" | undefined => {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return undefined;
  return Math.abs(dx) > Math.abs(dy) * 1.5 ? "sideways" : "other";
};

/** Whether letting go here carries on rather than springs back: far enough, or a quick flick. */
export const carriesOn = (distance: number, ms: number, size: number) =>
  Math.abs(distance) > size * 0.3 || (Math.abs(distance) > 30 && Math.abs(distance) / Math.max(ms, 1) > 0.4);

/** Which side the next page comes in from, or undefined when neither is a step from the other. */
export const pageSide = (
  from: string,
  to: string,
  tabs: { isActive: (path: string) => boolean }[]
): TSide | undefined => {
  if (from === to) return undefined;
  const parents = (path: string) => {
    const found: string[] = [];
    for (let up = phoneParent(path); up && !found.includes(up); up = phoneParent(up)) found.push(up);
    return found;
  };
  if (parents(to).length !== parents(from).length) return parents(to).length > parents(from).length ? 1 : -1;
  // The pages in none of the tabs come from the menu, which is after them.
  const tabOf = (path: string) => {
    const at = tabs.findIndex((tab) => tab.isActive(path));
    return at < 0 ? tabs.length : at;
  };
  const [before, after] = [tabOf(from), tabOf(to)];
  if (before === after) return undefined;
  return after > before ? 1 : -1;
};
