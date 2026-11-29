/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, parsePreferences } from "./preferences";

describe("preferences", () => {
  it("keeps known choices and replaces anything else with the default", () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("not json")).toEqual(DEFAULT_PREFERENCES);
    expect(
      parsePreferences(
        JSON.stringify({
          fontSize: "large",
          homeView: "inbox",
          openItemsIn: "page",
          pointerCursors: true,
          assignSelfOnCreate: true,
          extra: 1,
        })
      )
    ).toEqual({
      fontSize: "large",
      homeView: "inbox",
      openItemsIn: "page",
      pointerCursors: true,
      reduceMotion: false,
      assignSelfOnCreate: true,
      fadeStaleCards: true,
    });
    // A value from a newer or damaged copy falls back rather than breaking the app.
    expect(parsePreferences(JSON.stringify({ fontSize: "huge", reduceMotion: "yes" }))).toEqual(DEFAULT_PREFERENCES);
    // Fading stale cards is on unless it was turned off.
    expect(parsePreferences(JSON.stringify({ fadeStaleCards: "no" })).fadeStaleCards).toBe(true);
    expect(parsePreferences(JSON.stringify({ fadeStaleCards: false })).fadeStaleCards).toBe(false);
  });
});
