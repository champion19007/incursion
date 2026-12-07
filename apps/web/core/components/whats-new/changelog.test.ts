// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { CHANGELOG, unseenCount } from "./changelog";
import type { TRelease } from "./changelog";

const release = (id: string): TRelease => ({ id, date: id, title: id, items: ["x"] });
const releases = [release("2026-12-02"), release("2026-11-30-2"), release("2026-11-30"), release("2026-11-29")];

describe("What's new", () => {
  it("nudges a first visit about the newest release only, and shows nothing with no releases", () => {
    expect(unseenCount(releases, null)).toBe(1);
    expect(unseenCount([], null)).toBe(0);
  });

  it("counts releases newer than the last one opened", () => {
    expect(unseenCount(releases, "2026-12-02")).toBe(0);
    expect(unseenCount(releases, "2026-11-30")).toBe(2);
    expect(unseenCount(releases, "2026-11-29")).toBe(3);
  });

  it("still counts correctly when the release last opened was later removed", () => {
    expect(unseenCount(releases, "2026-11-30-1")).toBe(2);
  });

  it("keeps the real changelog newest first with unique, sortable ids", () => {
    const ids = CHANGELOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < ids.length; i++) expect(ids[i - 1] > ids[i]).toBe(true);
    for (const id of ids) expect(id).toMatch(/^\d{4}-\d{2}-\d{2}(-\d+)?$/);
    for (const entry of CHANGELOG) expect(entry.items.length).toBeGreaterThan(0);
  });
});
