// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it, vi } from "vitest";
import type { TIssue } from "@incursion/types";

vi.mock("@/lib/store-context", () => ({ store: {} }));
const { getOrderedWorkItems } = await import("./base-issues-utils");

const item = (id: string, sequence_id: number, created_at: string) => ({ id, sequence_id, created_at }) as TIssue;

describe("newest first", () => {
  it("puts the higher number first when two were made in the same second", () => {
    const sameSecond = "2026-12-10T10:00:00Z";
    const items = [
      item("a", 2, sameSecond),
      item("b", 3, sameSecond),
      item("c", 1, "2026-12-10T09:59:00Z"),
      item("d", 4, "2026-12-10T10:00:05Z"),
    ];
    expect(getOrderedWorkItems(items, "-created_at")).toEqual(["d", "b", "a", "c"]);
  });
});
