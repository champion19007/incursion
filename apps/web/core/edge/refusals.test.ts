/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { explained } from "./refusals";

describe("what a refusal says on screen", () => {
  it("turns codes into sentences and keeps the code", () => {
    expect(explained({ error: "last_admin", detail: "last_admin" })).toEqual({
      code: "last_admin",
      error: "You are the only admin. Make someone else an admin first.",
      detail: "You are the only admin. Make someone else an admin first.",
    });
    expect(
      explained({ error: "invalid_field", field: "target_date", detail: "target_date: invalid_field" }).error
    ).toBe("Check the target date.");
    expect(explained({ error: "role_forbids_plan_sprints" }).error).toBe(
      "Your project role does not permit plan sprints."
    );
    expect(explained({ error: "webhook_not_found" }).error).toBe("Webhook not found.");
  });

  it("leaves sentences and field errors alone", () => {
    const own = { error: "not_available_yet", detail: "This feature is not available yet." };
    expect(explained(own).error).toBe(own.detail);
    for (const data of [{ error: "Paste a web address." }, { identifier: ["TAKEN"] }, { detail: "Reload first." }])
      expect(explained(data)).toBe(data);
  });
});
