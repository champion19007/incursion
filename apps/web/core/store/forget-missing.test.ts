/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (c) 2026-present Incursion contributors
 */

import { expect, it } from "vitest";
import { forgetMissing } from "./forget-missing";

it("takes out what the fresh list no longer has, and leaves other projects alone", () => {
  const map = {
    kept: { id: "kept", project: "a" },
    deleted: { id: "deleted", project: "a" },
    elsewhere: { id: "elsewhere", project: "b" },
  };
  forgetMissing(map, [{ id: "kept" }], (item) => item.project === "a");
  expect(Object.keys(map)).toEqual(["kept", "elsewhere"]);
});
