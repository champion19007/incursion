// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useSyncExternalStore } from "react";

/**
 * How two-key shortcuts such as "N + P" are typed.
 * - "hold": hold the first key and press the second (the default).
 * - "sticky": press one key, let go, then press the next, for people who cannot hold two keys.
 * Kept per browser, like other accessibility settings of a device.
 */
export type TShortcutMode = "hold" | "sticky";

const KEY = "qq-shortcut-mode";
const listeners = new Set<() => void>();

/** This person's choice for keyboard shortcuts, kept in this browser. */
export const getShortcutMode = (): TShortcutMode => {
  try {
    return localStorage.getItem(KEY) === "sticky" ? "sticky" : "hold";
  } catch {
    return "hold";
  }
};

/** Saves this person's choice for keyboard shortcuts. */
export const setShortcutMode = (mode: TShortcutMode) => {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // Storage refused (private window): the choice lasts until the page reloads.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The current mode, updating everywhere when it changes. */
export const useShortcutMode = () => useSyncExternalStore(subscribe, getShortcutMode, (): TShortcutMode => "hold");
