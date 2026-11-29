// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { describe, expect, it } from "vitest";
import { LOOP_TEMPLATES, describeSchedule, toUtcSchedule } from "./loop-templates";

const localTime = (h: number, m: number) =>
  new Date(2026, 0, 5, h, m).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

describe("loop schedules", () => {
  it("stores the picked local time in UTC and shows it back in local time", () => {
    expect(describeSchedule(toUtcSchedule("day", 9 * 60 + 30))).toBe(`Every day at ${localTime(9, 30)}`);
    expect(describeSchedule(toUtcSchedule("week", 17 * 60, 5))).toBe(`Every Friday at ${localTime(17, 0)}`);
    const trigger = toUtcSchedule("week", 0, 1);
    expect(trigger.event).toBe("schedule");
    expect(Number(trigger.minute)).toBeGreaterThanOrEqual(0);
    expect(Number(trigger.minute)).toBeLessThan(1440);
  });

  it("gives every scheduled template a condition, so it never touches every work item", () => {
    for (const template of LOOP_TEMPLATES) {
      const draft = template.build("me");
      if (draft.trigger.event === "schedule") expect(draft.conditions.length).toBeGreaterThan(0);
    }
  });
});
