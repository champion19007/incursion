// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/** Which parts a page shows and where: one list of keys per area of the page. Keys in none are hidden. */
export type TArrangement<K extends string> = K[][];

/** Moves `key` into `area`, before the part now at `index` (at the end by default). An area of -1 hides it. */
export const place = <K extends string>(
  areas: TArrangement<K>,
  key: K,
  area: number,
  index = Infinity
): TArrangement<K> => {
  const from = areas[area]?.indexOf(key) ?? -1;
  // Taking it out of the same list first shifts everything after it up by one.
  const at = from !== -1 && from < index ? index - 1 : index;
  const next = areas.map((keys) => keys.filter((other) => other !== key));
  next[area]?.splice(at, 0, key);
  return next;
};
