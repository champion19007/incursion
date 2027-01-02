// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { carriesOn, directionOf, pageSide, startsAtEdge } from "./phone-swipe";
import { phoneTabs } from "./phone-tabs";

describe("phone swipe", () => {
  it("leaves the screen's edges to the browser", () => {
    expect([5, 200, 385].map((x) => startsAtEdge(x, 390))).toEqual([true, false, true]);
  });

  it("waits until it can tell a swipe from a scroll", () => {
    expect(directionOf(6, 2)).toBeUndefined();
    expect(directionOf(-20, 5)).toBe("sideways");
    expect(directionOf(20, 18)).toBe("other");
    expect(directionOf(2, 30)).toBe("other");
  });

  it("carries on after a long drag or a flick, and springs back otherwise", () => {
    expect(carriesOn(-150, 900, 390)).toBe(true);
    expect(carriesOn(40, 60, 390)).toBe(true);
    expect(carriesOn(40, 400, 390)).toBe(false);
    expect(carriesOn(12, 5, 390)).toBe(false);
  });

  it("brings pages in from the side they are on", () => {
    const tabs = phoneTabs("acme", "u1");
    const side = (from: string, to: string) => pageSide(from, to, tabs);
    expect(side("/acme/projects/", "/acme/projects/p1/issues/")).toBe(1);
    expect(side("/acme/browse/WEB-1/", "/acme/projects/")).toBe(-1);
    expect(side("/acme/reviews/", "/acme/reviews/r1/")).toBe(1);
    expect(side("/acme/", "/acme/notifications/")).toBe(1);
    expect(side("/acme/notifications/", "/acme/profile/u1/assigned/")).toBe(-1);
    expect(side("/acme/projects/p1/issues/", "/acme/projects/p1/cycles/")).toBeUndefined();
    expect(side("/acme/insights/", "/acme/reviews/")).toBeUndefined();
    expect(side("/acme/notifications/", "/acme/reviews/")).toBe(1);
  });
});
