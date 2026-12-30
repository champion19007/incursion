/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (c) 2026-present Incursion contributors
 */

/**
 * Popper modifiers for a menu drawn with `position: fixed`: it opens to the side of its button where the
 * screen has room. By default Popper looks for room inside the nearest box that cuts off what sticks out,
 * such as a rounded list, although a fixed menu is not cut off by it, so menus ran past the screen's edge.
 */
export const ON_SCREEN = [
  { name: "flip", options: { boundary: [] } },
  { name: "preventOverflow", options: { boundary: [], padding: 12 } },
];
