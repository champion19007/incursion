// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Phones: swipe left or right to go to the next tab, back, or to the menu, and pages slide in from
// the side they are on. A swipe presses the same tab or arrow a finger would, so nothing else has to know.
// A row of tabs takes part when it has data-swipe-tabs and marks the open one with aria-current or aria-selected.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { useUser } from "@/hooks/store/user";
import { isPhone } from "@/hooks/use-is-phone";
import { isMotionReduced, SHEET_EASE } from "@/lib/open-motion";
import { carriesOn, directionOf, pageSide, startsAtEdge, type TSide } from "./phone-swipe";
import { phoneTabs } from "./phone-tabs";

const OPEN = '[aria-current="page"], [aria-selected="true"]';
/** Things that use sideways movement themselves. */
const KEEPS_SWIPES =
  'input, textarea, select, [contenteditable="true"], [role="slider"], canvas, [data-picker-sheet], .qq-picker-shade';

/** The rows of tabs on screen, in page order: the last is the innermost. */
const rowsIn = (root: Element) =>
  [...root.querySelectorAll("[data-swipe-tabs]")].filter((row) => row.getClientRects().length > 0);
const tabsIn = (row: Element) => [...row.querySelectorAll<HTMLElement>('a, button, [role="tab"]')];
const openTab = (row: Element) => tabsIn(row).findIndex((tab) => tab.matches(OPEN));

/** What a row of tabs switches: everything after it. */
const panelsOf = (row: Element, root: Element) => {
  let at = row;
  while (!at.nextElementSibling && at.parentElement && at.parentElement !== root) at = at.parentElement;
  const panels: HTMLElement[] = [];
  for (let next = at.nextElementSibling; next; next = next.nextElementSibling)
    if (next instanceof HTMLElement) panels.push(next);
  return panels;
};

const scrollsSideways = (target: Element, root: Element) => {
  for (let at: Element | null = target; at && at !== root; at = at.parentElement)
    if (at.scrollWidth > at.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(at).overflowX)) return true;
  return false;
};

const slideIn = (elements: HTMLElement[], side: TSide) => {
  if (isMotionReduced()) return;
  for (const element of elements)
    element.animate(
      [
        { translate: `${side * 35}% 0`, opacity: 0 },
        { translate: "0 0", opacity: 1 },
      ],
      { duration: 280, easing: SHEET_EASE }
    );
};

/** Calls back once the address or the open tab has changed, or after a moment in which neither did. */
const untilMoved = (row: Element | undefined, was: number, elements: HTMLElement[], then: () => void) => {
  const path = window.location.pathname;
  const until = performance.now() + 1500;
  const look = () => {
    const moved = window.location.pathname !== path || (row && openTab(row) !== was);
    if (moved || performance.now() > until || !elements.some((element) => element.isConnected)) then();
    else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};

type TStep = { moves: HTMLElement[]; go: () => void };

/** What a swipe to this side does here: the innermost tabs first, then back, the bottom tabs, and the menu. */
const stepTo = (side: TSide, target: Element, root: HTMLElement): TStep | undefined => {
  const press = (element: HTMLElement | null | undefined, moves = [root]) =>
    element ? { moves, go: () => element.click() } : undefined;
  const rows = rowsIn(root);
  for (let at = rows.length - 1; at >= 0; at--) {
    const row = rows[at]!;
    const panels = panelsOf(row, root);
    const open = openTab(row);
    const next = open < 0 ? undefined : tabsIn(row)[open + side];
    if (next && panels.some((panel) => panel.contains(target))) return press(next, panels);
  }
  if (side < 0) {
    // A full-screen panel over the page (use-phone-back-closes.ts).
    if (window.history.state?.usr?.phonePanel) return { moves: [root], go: () => window.history.back() };
    const back = document.querySelector<HTMLElement>("[data-phone-back]");
    if (back) return press(back);
  }
  const bar = document.querySelector("[data-phone-tabs]");
  // The menu is the last of them, and stands for every page in none of the others.
  const tabs = bar ? tabsIn(bar) : [];
  const open = bar ? openTab(bar) : -1;
  const next = tabs[(open < 0 ? tabs.length - 1 : open) + side] ?? (side > 0 ? tabs.at(-1) : undefined);
  return press(next, next?.tagName === "A" ? [root] : []);
};

/** Listens on the page's frame and slides what is in it. */
export const usePhoneSwipe = (frame: RefObject<HTMLElement | null>) => {
  const pathname = usePathname() ?? "";
  const { data: user } = useUser();
  const last = useRef<{ path: string; row?: string; open: number }>({ path: pathname, open: -1 });

  // A new page slides in; between the tabs of one row, only what is under the row does.
  useLayoutEffect(() => {
    const root = frame.current;
    if (!root) return;
    const before = last.current;
    const row = rowsIn(root)[0];
    const name = row?.getAttribute("data-swipe-tabs") ?? undefined;
    const open = row ? openTab(row) : -1;
    last.current = { path: pathname, row: name, open };
    if (before.path === pathname || !isPhone()) return;
    if (row && name === before.row && open >= 0 && before.open >= 0) {
      if (open !== before.open) slideIn(panelsOf(row, root), open > before.open ? 1 : -1);
      return;
    }
    const side = pageSide(before.path, pathname, phoneTabs(pathname.split("/")[1] ?? "", user?.id));
    if (side) slideIn([root], side);
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies -- once per page
  }, [pathname]);

  useEffect(() => {
    const root = frame.current;
    if (!root) return;
    let start: { x: number; y: number; at: number; target: Element } | undefined;
    let side: TSide | undefined;
    let step: TStep | undefined;
    let moved: HTMLElement[] = [];
    let dx = 0;

    const begin = (event: TouchEvent) => {
      start = side = step = undefined;
      const touch = event.touches[0]!;
      const target = event.target;
      if (!isPhone() || event.touches.length > 1 || !(target instanceof Element)) return;
      if (startsAtEdge(touch.clientX, innerWidth) || target.closest(KEEPS_SWIPES) || scrollsSideways(target, root))
        return;
      start = { x: touch.clientX, y: touch.clientY, at: event.timeStamp, target };
    };

    const move = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.touches[0]!;
      dx = touch.clientX - start.x;
      if (!side) {
        const direction = directionOf(dx, touch.clientY - start.y);
        if (!direction) return;
        // Not cancelable: the browser is already scrolling.
        if (direction === "other" || !event.cancelable) return void (start = undefined);
        side = dx < 0 ? 1 : -1;
        step = stepTo(side, start.target, root);
        moved = step?.moves ?? [root];
      }
      event.preventDefault();
      // Only the way it started, and with resistance where there is nowhere to go.
      const along = side > 0 ? Math.min(dx, 0) : Math.max(dx, 0);
      for (const element of moved) element.style.translate = `${step ? along : along * 0.2}px 0`;
    };

    const end = (event: TouchEvent) => {
      if (!start || !side) return void (start = undefined);
      const goes = event.type === "touchend" && step && dx * side < 0;
      const carried = goes && carriesOn(dx, event.timeStamp - start.at, innerWidth);
      const elements = moved;
      start = undefined;
      const from = elements.map((element) => element.style.translate);
      for (const element of elements) element.style.translate = "";
      if (!carried) {
        if (!isMotionReduced())
          elements.forEach((element, index) =>
            element.animate([{ translate: from[index] }, { translate: "0 0" }], { duration: 260, easing: SHEET_EASE })
          );
        return;
      }
      const row = rowsIn(root).find((one) => elements[0] && panelsOf(one, root)[0] === elements[0]);
      const was = row ? openTab(row) : -1;
      // The old page leaves while the new one is got ready, and is put back if nothing came of it.
      const leaving = elements.map((element, index) =>
        element.animate([{ translate: from[index] }, { translate: `${-side! * 100}% 0`, opacity: 0 }], {
          duration: isMotionReduced() ? 0 : 160,
          easing: "ease-out",
          fill: "forwards",
        })
      );
      untilMoved(row, was, elements, () => leaving.forEach((animation) => animation.cancel()));
      step!.go();
    };

    // Tabs of one page: what is under them slides too, tapped or swiped.
    const press = (event: MouseEvent) => {
      const row = (event.target as Element).closest("[data-swipe-tabs]");
      if (!row || !isPhone()) return;
      const was = openTab(row);
      untilMoved(row, was, [root], () => {
        const open = openTab(row);
        if (row.isConnected && open >= 0 && was >= 0 && open !== was) slideIn(panelsOf(row, root), open > was ? 1 : -1);
      });
    };

    root.addEventListener("touchstart", begin, { passive: true });
    root.addEventListener("touchmove", move, { passive: false });
    root.addEventListener("touchend", end);
    root.addEventListener("touchcancel", end);
    root.addEventListener("click", press, true);
    return () => {
      root.removeEventListener("touchstart", begin);
      root.removeEventListener("touchmove", move);
      root.removeEventListener("touchend", end);
      root.removeEventListener("touchcancel", end);
      root.removeEventListener("click", press, true);
    };
  }, [frame]);
};
