/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Settings > Preferences: how the app looks and behaves for one person. Applied at once from this
// browser's copy, then from the server copy (edge: /api/users/me/data), so they follow the person
// across devices.

import { isEdgeBackend } from "./config";

export type TPreferences = {
  fontSize: "small" | "default" | "large";
  homeView: "home" | "your-work" | "inbox";
  openItemsIn: "peek" | "page";
  pointerCursors: boolean;
  reduceMotion: boolean;
  assignSelfOnCreate: boolean;
  fadeStaleCards: boolean;
};

export const DEFAULT_PREFERENCES: TPreferences = {
  fontSize: "default",
  homeView: "home",
  openItemsIn: "peek",
  pointerCursors: false,
  reduceMotion: false,
  assignSelfOnCreate: false,
  fadeStaleCards: true,
};

const CACHE_KEY = "qwertyqas:preferences";
const SERVER_KEY = "preferences";

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T) =>
  allowed.includes(value as T) ? (value as T) : fallback;

/** Known keys with allowed values only, so a damaged or old copy cannot break the app. */
export const parsePreferences = (text: string | null | undefined): TPreferences => {
  let raw: Record<string, unknown> = {};
  try {
    raw = (JSON.parse(text ?? "{}") as Record<string, unknown>) ?? {};
  } catch {
    // Unreadable copy: defaults.
  }
  return {
    fontSize: pick(raw.fontSize, ["small", "default", "large"], DEFAULT_PREFERENCES.fontSize),
    homeView: pick(raw.homeView, ["home", "your-work", "inbox"], DEFAULT_PREFERENCES.homeView),
    openItemsIn: pick(raw.openItemsIn, ["peek", "page"], DEFAULT_PREFERENCES.openItemsIn),
    pointerCursors: raw.pointerCursors === true,
    reduceMotion: raw.reduceMotion === true,
    assignSelfOnCreate: raw.assignSelfOnCreate === true,
    // On unless turned off.
    fadeStaleCards: raw.fadeStaleCards !== false,
  };
};

const readCache = () => {
  try {
    return globalThis.localStorage?.getItem(CACHE_KEY) ?? null;
  } catch {
    return null;
  }
};

let current = parsePreferences(readCache());

/** This person's settings, as last loaded or saved. */
export const preferences = () => current;

/** The address the app was opened at: the default home view applies only when that was the start. */
export const startPath = globalThis.location?.pathname ?? "/";

/** The look: attributes on <html> that styles/globals.css reads. */
const apply = (value: TPreferences) => {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  root.dataset.fontSize = value.fontSize;
  root.dataset.pointerCursors = String(value.pointerCursors);
  root.dataset.reduceMotion = String(value.reduceMotion);
};

const remember = (value: TPreferences) => {
  current = value;
  apply(value);
  try {
    globalThis.localStorage?.setItem(CACHE_KEY, JSON.stringify(value));
  } catch {
    // Storage blocked: still applied for this visit.
  }
};

/** At start: this browser's copy now, the server's copy once it arrives. */
export const loadPreferences = async () => {
  apply(current);
  if (!isEdgeBackend) return;
  try {
    const response = await fetch(`/api/users/me/data/${SERVER_KEY}`, { credentials: "same-origin" });
    if (!response.ok) return;
    const { value } = (await response.json()) as { value: string | null };
    if (value) remember(parsePreferences(value));
  } catch {
    // Offline or signed out: this browser's copy stands.
  }
};

/** Changes some settings, here at once and then on the server. */
export const savePreferences = async (change: Partial<TPreferences>) => {
  const next = { ...current, ...change };
  remember(next);
  if (!isEdgeBackend) return;
  const response = await fetch(`/api/users/me/data/${SERVER_KEY}`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ value: JSON.stringify(next) }),
  });
  if (!response.ok) throw new Error("preferences_not_saved");
};
