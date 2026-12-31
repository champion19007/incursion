/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { validateDisplayName } from "@incursion/utils";

// The profile form must accept the name people sign up with, such as a Google account's full name.
describe("display name check on the profile form", () => {
  it("accepts names with single spaces between words", () => {
    expect(validateDisplayName("Sai Yashwant Reddy Panthy")).toBe(true);
    expect(validateDisplayName("josé_123")).toBe(true);
  });

  it("rejects stray spaces and risky characters", () => {
    expect(validateDisplayName(" Ada")).not.toBe(true);
    expect(validateDisplayName("Ada  Lovelace")).not.toBe(true);
    expect(validateDisplayName("Ada<script>")).not.toBe(true);
  });
});
