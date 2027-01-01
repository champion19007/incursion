// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { expect, it } from "vitest";
import { SWR_SCREENS } from "./live-refresh";

it("only names SWR keys that a screen loads with", () => {
  const screens = Object.values(
    import.meta.glob<string>(["../**/*.{ts,tsx}", "!./live-refresh*"], {
      query: "?raw",
      import: "default",
      eager: true,
    })
  ).join("\n");
  const unused = Object.values(SWR_SCREENS)
    .flat()
    .filter((key) => !screens.includes(`["${key}"`));
  expect(unused).toEqual([]);
});
