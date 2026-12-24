/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_HOME, parseHome } from "./panels";

describe("parseHome", () => {
  it("uses the default when nothing valid is saved", () => {
    for (const raw of [null, "not json", '{"a":1}']) expect(parseHome(raw)).toEqual(DEFAULT_HOME);
  });

  it("keeps a saved arrangement, without unknown or repeated panels", () => {
    expect(parseHome('[["recents"],["activity","gone"],[],["open_work","recents"]]')).toEqual([
      ["recents"],
      ["activity"],
      [],
      ["open_work"],
    ]);
    expect(parseHome('[["recents"]]')).toEqual([["recents"], [], [], []]);
  });

  it("puts panels saved before they could be moved in their usual places", () => {
    expect(parseHome('["activity","checklist","getting_started","open_work","gone"]')).toEqual([
      ["getting_started"],
      ["open_work"],
      ["checklist"],
      ["activity"],
    ]);
    expect(parseHome("[]")).toEqual([[], [], [], []]);
  });
});
