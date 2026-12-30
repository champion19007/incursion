/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (c) 2026-present Incursion contributors
 */

/** Takes out of `map` what a fresh list no longer has: someone else deleted or archived it. */
export const forgetMissing = <T extends { id: string }>(
  map: Record<string, T>,
  found: { id: string }[],
  /** Whether the list would have had this one; the map also holds other projects' items. */
  belongs: (item: T) => boolean
) => {
  const ids = new Set(found.map((item) => item.id));
  for (const item of Object.values(map)) if (belongs(item) && !ids.has(item.id)) delete map[item.id];
};
