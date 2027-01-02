/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Menus, dropdowns and dialogs grow out of the place you clicked, as on macOS, instead of
// appearing at once. One observer for the whole app: no component needs to change.
//
// - Only surfaces that appear just after a click or key press animate, so page loads stay calm.
// - Animates the `scale` property, not `transform`: dropdowns are positioned with `transform`,
//   which an animation of it would override.
// - Respects "reduce motion", the system's and Settings > Preferences.

import { isPhone } from "@/hooks/use-is-phone";

/** How sheets and pages move: quick at first, then settling, as on a phone. */
export const SHEET_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/** Floating surfaces: menus, list boxes, popovers, dialog panels. */
const SURFACE = [
  '[role="menu"]',
  '[role="listbox"]',
  '[role="dialog"]',
  "[data-popper-placement]",
  '[id^="headlessui-dialog-panel"]',
  '[id^="headlessui-popover-panel"]',
  '[id^="headlessui-menu-items"]',
  '[id^="headlessui-listbox-options"]',
  '[id^="headlessui-combobox-options"]',
].join(",");

/** How long after an interaction a new surface counts as its result. */
const RECENT_MS = 700;

let origin: { x: number; y: number; at: number; byKey: boolean } | null = null;

const remember = (x: number, y: number, byKey: boolean) => {
  origin = { x, y, at: performance.now(), byKey };
};

/**
 * The element to scale. A full-screen wrapper (a dialog's backdrop layer) is not it: its panel is.
 * Nor is an empty wrapper: Headless UI menus and selects put a size-less `fixed` element around
 * the panel Popper positions, so look inside for the first child that has a size.
 */
const panelOf = (element: HTMLElement): HTMLElement | null => {
  const box = element.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) {
    for (const child of element.querySelectorAll<HTMLElement>("*")) {
      const inner = child.getBoundingClientRect();
      if (inner.width > 0 && inner.height > 0) return child;
    }
    return null;
  }
  if (box.width < innerWidth * 0.95 || box.height < innerHeight * 0.95) return element;
  return element.querySelector<HTMLElement>('[id^="headlessui-dialog-panel"], [data-dialog-panel]');
};

/** Asked for less motion, in the system or in Preferences. */
export const isMotionReduced = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.reduceMotion === "true";

const grow = (element: HTMLElement, batch: Set<HTMLElement>) => {
  if (element.dataset.qqGrown) return;
  element.dataset.qqGrown = "1";
  // Inside something growing in the same batch (a list in a dialog): it grows with its parent.
  for (const outer of batch) if (outer.contains(element)) return;
  batch.add(element);
  if (!origin || performance.now() - origin.at > RECENT_MS || isMotionReduced()) return;
  const from = origin;
  // Measure in the frame before the first paint: by then Popper has placed the panel (its first
  // update runs after this observer), and nothing has been drawn at full size yet.
  requestAnimationFrame(() => {
    const panel = panelOf(element);
    // Sheets on phones rise from the bottom instead (phone-sheets.ts, ModalCore).
    if (!panel || (isPhone() && panel.matches("[data-picker-sheet], [data-phone-sheet]"))) return;
    const box = panel.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    // The click point relative to the panel, kept inside it so the growth starts at its edge.
    const x = Math.min(Math.max(from.x - box.left, 0), box.width);
    const y = Math.min(Math.max(from.y - box.top, 0), box.height);
    const isDialog = box.width > 360 && box.height > 200;
    panel.style.transformOrigin = `${x}px ${y}px`;
    panel.animate(
      [
        { scale: isDialog ? "0.88" : "0.92", opacity: 0 },
        { scale: "1", opacity: 1 },
      ],
      // A key press should feel immediate: no pointer to follow, and the next key often comes at once.
      { duration: from.byKey ? 80 : isDialog ? 240 : 170, easing: "cubic-bezier(0.2, 0.9, 0.3, 1.05)" }
    );
  });
};

/** Starts the observer once, in the browser. */
export const startOpenMotion = () => {
  if (typeof window === "undefined" || typeof MutationObserver === "undefined") return;
  if (typeof Element.prototype.animate !== "function") return;

  addEventListener("pointerdown", (event: PointerEvent) => remember(event.clientX, event.clientY, false), true);
  addEventListener(
    "keydown",
    () => {
      // Keyboard: grow from the focused control, or from the middle of the screen.
      const focused = document.activeElement?.getBoundingClientRect();
      if (focused && focused.width > 0)
        remember(focused.left + focused.width / 2, focused.top + focused.height / 2, true);
      else remember(innerWidth / 2, innerHeight / 3, true);
    },
    true
  );

  // Runs before the browser paints the new nodes, so nothing flashes at full size first.
  new MutationObserver((records) => {
    const batch = new Set<HTMLElement>();
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches(SURFACE)) grow(node, batch);
        for (const inner of node.querySelectorAll<HTMLElement>(SURFACE)) grow(inner, batch);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
};
