// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Phones: every picker and menu opens as a sheet over the bottom of the screen, and sheets and dialogs
// close when dragged down. One observer for the whole app, as in open-motion.ts: no picker has to change.
//
// Popper marks each picker's panel with data-popper-placement. Here the panel is lifted into the
// browser's top layer where it stands, so nothing around it can cut it off and it still closes, picks
// and searches as before. A menu without Popper asks for the same with data-phone-picker="Title". The look is in styles/globals.css, under [data-picker-sheet].

import { carriesOn } from "@/components/navigation/phone-swipe";
import { isPhone } from "@/hooks/use-is-phone";
import { isMotionReduced, SHEET_EASE } from "./open-motion";

const UNDER_A_FINGER = 'input, textarea, [contenteditable="true"], [role="slider"]';

/** The open pickers, each with the dimmed layer behind it. */
const open = new Map<HTMLElement, HTMLElement>();
let pressed: Element | null = null;

/** The pressed button's name, without its value: "Priority: High" gives "Priority". */
const titleOf = () =>
  (pressed?.closest("button, a, [role='button']")?.getAttribute("aria-label") ?? "").split(":")[0]!.trim();

const isScrolled = (target: Element) => {
  for (let at: Element | null = target; at; at = at.parentElement) if (at.scrollTop > 0) return true;
  return false;
};

/** Follows a finger that pulls the sheet down, then closes it or lets it spring back. */
const closeWhenDragged = (sheet: HTMLElement, close: () => void) => {
  let start: { x: number; y: number; at: number } | undefined;
  let isDragging = false;
  let down = 0;

  sheet.addEventListener(
    "touchstart",
    (event) => {
      const target = event.target as Element;
      const { clientX: x, clientY: y } = event.touches[0]!;
      const isFree = isPhone() && event.touches.length === 1 && !target.closest(UNDER_A_FINGER) && !isScrolled(target);
      start = isFree ? { x, y, at: event.timeStamp } : undefined;
      isDragging = false;
      down = 0;
    },
    { passive: true }
  );
  sheet.addEventListener(
    "touchmove",
    (event) => {
      if (!start) return;
      const { clientX, clientY } = event.touches[0]!;
      const [dx, dy] = [clientX - start.x, clientY - start.y];
      if (!isDragging) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        if (dy < Math.abs(dx) || !event.cancelable) return void (start = undefined);
        isDragging = true;
        sheet.style.transition = "none";
      }
      event.preventDefault();
      down = Math.max(dy, 0);
      sheet.style.translate = `0 ${down}px`;
    },
    { passive: false }
  );
  const end = (event: TouchEvent) => {
    if (!start || !isDragging) return;
    const goes = event.type === "touchend" && carriesOn(down, event.timeStamp - start.at, sheet.offsetHeight);
    start = undefined;
    // What closing it changes in its look waits until it is out of sight.
    sheet.style.transition = isMotionReduced()
      ? "none"
      : goes
        ? "translate 150ms ease-in, clip-path 0s 150ms, opacity 0s 150ms"
        : `translate 260ms ${SHEET_EASE}`;
    sheet.style.translate = goes ? "0 110%" : "0 0";
    if (goes) close();
    // Back in place after a spring back, or when it stayed open after all, such as to ask about unsaved work.
    setTimeout(() => Object.assign(sheet.style, { translate: "", transition: "" }), goes ? 500 : 300);
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
};

const pressEscape = (sheet: HTMLElement) =>
  sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

const openPicker = (panel: HTMLElement) => {
  if (open.has(panel) || !isPhone() || typeof panel.showPopover !== "function") return;
  panel.dataset.pickerSheet = panel.dataset.phonePicker ?? titleOf();
  panel.dataset.qqGrown = "1";
  const shade = document.createElement("div");
  shade.className = "qq-picker-shade";
  // Inside the dialog it belongs to, or a tap on it would close the dialog as well.
  (panel.closest("[data-phone-sheet]") ?? document.body).append(shade);
  for (const layer of [shade, panel]) {
    layer.popover = "manual";
    layer.showPopover();
  }
  open.set(panel, shade);
  closeWhenDragged(panel, () => {
    // What every picker listens for: a press outside it. Menus that want more than that get Escape.
    shade.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    setTimeout(() => panel.isConnected && pressEscape(panel), 50);
  });
  if (isMotionReduced()) return;
  shade.animate([{ opacity: 0 }, { opacity: 1 }], 200);
  panel.animate([{ translate: "0 110%" }, { translate: "0 0" }], { duration: 320, easing: SHEET_EASE });
};

/** React takes a closed panel away at once, so a copy of it slides out. */
const leave = (panel: HTMLElement, shade: HTMLElement) => {
  open.delete(panel);
  shade.style.pointerEvents = "none";
  if (isMotionReduced()) return shade.remove();
  const copy = panel.cloneNode(true) as HTMLElement;
  copy.inert = true;
  // Or the observer below would open it as a new one.
  delete copy.dataset.phonePicker;
  for (const one of [copy, ...copy.querySelectorAll("[id]")]) one.removeAttribute("id");
  document.body.append(copy);
  copy.showPopover();
  copy.animate({ translate: "0 110%" }, { duration: 200, easing: "ease-in", fill: "forwards" });
  const fade = shade.animate({ opacity: 0 }, { duration: 200, fill: "forwards" });
  const remove = () => [copy, shade].forEach((layer) => layer.remove());
  fade.finished.then(remove, remove);
};

/** Starts the observer once, in the browser. */
export const startPhoneSheets = () => {
  if (typeof window === "undefined" || typeof Element.prototype.animate !== "function") return;
  addEventListener("pointerdown", (event) => (pressed = event.target as Element), true);

  // iPhones lay the keyboard over the page; sheets then stand on it instead of behind it.
  const view = window.visualViewport;
  view?.addEventListener("resize", () => {
    const hidden = Math.max(0, innerHeight - view.height - view.offsetTop);
    document.documentElement.style.setProperty("--qq-keyboard", `${Math.round(hidden)}px`);
  });

  // Runs before the browser paints, so a picker is never seen in its desktop place first.
  new MutationObserver((records) => {
    for (const { type, target, addedNodes } of records) {
      if (type === "attributes") openPicker(target as HTMLElement);
      for (const node of addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        const sheets = "[data-phone-sheet], [data-phone-picker]";
        for (const one of [node, ...node.querySelectorAll<HTMLElement>(sheets)])
          if (one.matches("[data-phone-picker]")) openPicker(one);
          else if (one.matches(sheets)) closeWhenDragged(one, () => pressEscape(one));
      }
    }
    for (const [panel, shade] of open) if (!panel.isConnected) leave(panel, shade);
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-popper-placement"],
  });
};
