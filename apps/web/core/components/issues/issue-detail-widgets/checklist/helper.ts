/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

type TOrdered = { id: string; sort_order: number; done: boolean };

const GAP = 65_535;

/** "done / total" for the checklist header. */
export const checklistProgress = (items: readonly TOrdered[]) =>
  `${items.filter((item) => item.done).length} / ${items.length}`;

/**
 * The sort_order that puts the item `movedId` where `targetId` is now (before it when moving up,
 * after it when moving down), halfway between its new neighbours. Undefined when nothing moves.
 */
export const sortOrderForMove = (items: readonly TOrdered[], movedId: string, targetId: string) => {
  const from = items.findIndex((item) => item.id === movedId);
  const to = items.findIndex((item) => item.id === targetId);
  if (from < 0 || to < 0 || from === to) return undefined;
  const rest = items.filter((item) => item.id !== movedId);
  // In the list without the moved item, it goes at index `to` (moving up or down alike).
  const before = rest[to - 1]?.sort_order;
  const after = rest[to]?.sort_order;
  if (before === undefined) return (after ?? GAP) - GAP;
  if (after === undefined) return before + GAP;
  return (before + after) / 2;
};
