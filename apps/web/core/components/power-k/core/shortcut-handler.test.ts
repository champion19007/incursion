/**
 * Copyright (c) 2026-present Qwertyqas contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, it, vi } from "vitest";
import { PowerKCommandRegistry } from "./registry";
import { formatModifierShortcut, isTypingInInput, ShortcutHandler } from "./shortcut-handler";
import type { TPowerKCommandConfig, TPowerKContext } from "./types";

const makeContext = (): TPowerKContext => ({
  params: { workspaceSlug: "acme", projectId: "proj-1" },
  activeCommand: null,
  activeContext: null,
  shouldShowContextBasedActions: false,
  setShouldShowContextBasedActions: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() } as unknown as TPowerKContext["router"],
  closePalette: vi.fn(),
  setActiveCommand: vi.fn(),
  setActivePage: vi.fn(),
});

const makeKeyboardEvent = (
  key: string,
  options: {
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    target?: EventTarget | null;
  } = {}
) => {
  let defaultPrevented = false;
  return {
    key,
    ctrlKey: options.ctrlKey ?? false,
    metaKey: options.metaKey ?? false,
    altKey: options.altKey ?? false,
    shiftKey: options.shiftKey ?? false,
    target: options.target ?? null,
    preventDefault: () => {
      defaultPrevented = true;
    },
    get defaultPrevented() {
      return defaultPrevented;
    },
  } as unknown as KeyboardEvent;
};

const makeMockElement = (tagName: string, attributes: Record<string, string> = {}, classList: string[] = []) =>
  ({
    tagName,
    getAttribute: (attr: string) => attributes[attr] ?? null,
    classList: {
      contains: (cls: string) => classList.includes(cls),
    },
  }) as unknown as EventTarget;

describe("shortcut-handler", () => {
  it("formats modifier shortcuts correctly", () => {
    expect(formatModifierShortcut(makeKeyboardEvent("k", { metaKey: true }))).toBe("cmd+k");
    expect(formatModifierShortcut(makeKeyboardEvent("k", { ctrlKey: true }))).toBe("cmd+k");
    expect(formatModifierShortcut(makeKeyboardEvent("/", { metaKey: true, shiftKey: true }))).toBe("cmd+shift+/");
    expect(formatModifierShortcut(makeKeyboardEvent("c", { shiftKey: true }))).toBe("shift+c");
    expect(formatModifierShortcut(makeKeyboardEvent(" ", { metaKey: true }))).toBe("cmd+space");
  });

  it("identifies typing in inputs and editors", () => {
    expect(isTypingInInput(null)).toBe(false);

    const input = makeMockElement("INPUT");
    expect(isTypingInInput(input)).toBe(true);

    const textarea = makeMockElement("TEXTAREA");
    expect(isTypingInInput(textarea)).toBe(true);

    const editable = makeMockElement("DIV", { contenteditable: "true" });
    expect(isTypingInInput(editable)).toBe(true);

    const proseMirror = makeMockElement("DIV", {}, ["ProseMirror"]);
    expect(isTypingInInput(proseMirror)).toBe(true);

    const button = makeMockElement("BUTTON");
    expect(isTypingInInput(button)).toBe(false);
  });

  it("handles Cmd+K and / to open palette", () => {
    const registry = new PowerKCommandRegistry();
    const openPalette = vi.fn();
    const handler = new ShortcutHandler(registry, makeContext, openPalette);

    // Cmd+K opens palette
    const cmdK = makeKeyboardEvent("k", { metaKey: true });
    handler.handleKeyDown(cmdK);
    expect(openPalette).toHaveBeenCalledTimes(1);
    expect(cmdK.defaultPrevented).toBe(true);

    // / opens palette when not in input
    const slash = makeKeyboardEvent("/");
    handler.handleKeyDown(slash);
    expect(openPalette).toHaveBeenCalledTimes(2);
    expect(slash.defaultPrevented).toBe(true);

    // / does NOT open palette when typing in input
    const input = makeMockElement("INPUT");
    const slashInInput = makeKeyboardEvent("/", { target: input });
    handler.handleKeyDown(slashInInput);
    expect(openPalette).toHaveBeenCalledTimes(2);
  });

  it("executes single-key shortcut 'c' to create work item", () => {
    const registry = new PowerKCommandRegistry();
    const openPalette = vi.fn();
    const createAction = vi.fn();

    const createCommand: TPowerKCommandConfig = {
      id: "create_work_item",
      type: "action",
      group: "create",
      i18n_title: "Create work item",
      shortcut: "c",
      action: createAction,
      isEnabled: () => true,
      isVisible: () => true,
      closeOnSelect: true,
    };
    registry.register(createCommand);

    const handler = new ShortcutHandler(registry, makeContext, openPalette);

    // 'c' triggers create action
    const event = makeKeyboardEvent("c");
    handler.handleKeyDown(event);
    expect(createAction).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);

    // 'c' does not trigger when typing in input
    const input = makeMockElement("INPUT");
    handler.handleKeyDown(makeKeyboardEvent("c", { target: input }));
    expect(createAction).toHaveBeenCalledTimes(1);
  });

  it("executes '?' shortcut even though Shift key is held", () => {
    const registry = new PowerKCommandRegistry();
    const openPalette = vi.fn();
    const helpAction = vi.fn();

    const helpCommand: TPowerKCommandConfig = {
      id: "open_keyboard_shortcuts",
      type: "action",
      group: "help",
      i18n_title: "Shortcuts",
      shortcut: "?",
      action: helpAction,
      isEnabled: () => true,
      isVisible: () => true,
      closeOnSelect: true,
    };
    registry.register(helpCommand);

    const handler = new ShortcutHandler(registry, makeContext, openPalette);

    // Shift + / produces e.key = "?" and e.shiftKey = true
    const event = makeKeyboardEvent("?", { shiftKey: true });
    handler.handleKeyDown(event);
    expect(helpAction).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("executes key sequence like 'gi'", () => {
    const registry = new PowerKCommandRegistry();
    const openPalette = vi.fn();
    const navAction = vi.fn();

    const navCommand: TPowerKCommandConfig = {
      id: "nav_project_work_items",
      type: "action",
      group: "navigation",
      i18n_title: "Go to issues",
      keySequence: "gi",
      action: navAction,
      isEnabled: () => true,
      isVisible: () => true,
      closeOnSelect: true,
    };
    registry.register(navCommand);

    const handler = new ShortcutHandler(registry, makeContext, openPalette);

    // Press 'g'
    handler.handleKeyDown(makeKeyboardEvent("g"));
    expect(navAction).not.toHaveBeenCalled();

    // Press 'i'
    const eventI = makeKeyboardEvent("i");
    handler.handleKeyDown(eventI);
    expect(navAction).toHaveBeenCalledTimes(1);
    expect(eventI.defaultPrevented).toBe(true);
  });

  it("runs a two-key shortcut only while the first key is held, unless sticky keys is on", () => {
    const registry = new PowerKCommandRegistry();
    const newProject = vi.fn();
    registry.register({
      id: "create_project",
      type: "action",
      group: "create",
      i18n_title: "New project",
      keySequence: "np",
      action: newProject,
      isEnabled: () => true,
      isVisible: () => true,
      closeOnSelect: true,
    });

    // Hold mode: N held, then P.
    const hold = new ShortcutHandler(registry, makeContext, vi.fn(), () => "hold");
    hold.handleKeyDown(makeKeyboardEvent("n"));
    hold.handleKeyDown(makeKeyboardEvent("p"));
    expect(newProject).toHaveBeenCalledTimes(1);
    hold.handleKeyUp(makeKeyboardEvent("n"));
    // Letting go of N first means P alone: nothing happens.
    hold.handleKeyDown(makeKeyboardEvent("n"));
    hold.handleKeyUp(makeKeyboardEvent("n"));
    hold.handleKeyDown(makeKeyboardEvent("p"));
    expect(newProject).toHaveBeenCalledTimes(1);

    // Sticky keys: N, let go, then P.
    const sticky = new ShortcutHandler(registry, makeContext, vi.fn(), () => "sticky");
    sticky.handleKeyDown(makeKeyboardEvent("n"));
    sticky.handleKeyUp(makeKeyboardEvent("n"));
    sticky.handleKeyDown(makeKeyboardEvent("p"));
    expect(newProject).toHaveBeenCalledTimes(2);
  });

  it("waits for a key that also starts a combination to be let go before running it alone", () => {
    const registry = new PowerKCommandRegistry();
    const single = vi.fn();
    const chord = vi.fn();
    const base = {
      type: "action",
      group: "create",
      isEnabled: () => true,
      isVisible: () => true,
      closeOnSelect: true,
    } as const;
    registry.register({ ...base, id: "single", i18n_title: "Single", shortcut: "g", action: single });
    registry.register({ ...base, id: "chord", i18n_title: "Chord", keySequence: "gi", action: chord });

    const handler = new ShortcutHandler(registry, makeContext, vi.fn(), () => "hold");
    handler.handleKeyDown(makeKeyboardEvent("g"));
    expect(single).not.toHaveBeenCalled();
    handler.handleKeyDown(makeKeyboardEvent("i"));
    handler.handleKeyUp(makeKeyboardEvent("g"));
    expect(chord).toHaveBeenCalledTimes(1);
    expect(single).not.toHaveBeenCalled();

    handler.handleKeyDown(makeKeyboardEvent("g"));
    handler.handleKeyUp(makeKeyboardEvent("g"));
    expect(single).toHaveBeenCalledTimes(1);
  });
});
