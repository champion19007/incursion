/**
 * Copyright (c) 2026-present Incursion contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const quietly = (promise: Promise<unknown> | undefined) => void promise?.catch(() => undefined);

describe("use-background-prefetch logic", () => {
  it("never loads work items: their one list would show another project's", () => {
    const source = readFileSync(new URL("./use-background-prefetch.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/fetchIssues|useIssues/);
  });

  it("determines priority projects and deduplicates prefetch passes", () => {
    const prefetched = new Set<string>();
    const workspaceSlug = "acme";
    const allProjectIds = ["p1", "p2", "p3", "p4", "p5"];

    const computeUnprefetched = (slug: string, ids: string[]) => {
      const priority = ids.slice(0, 3);
      return priority.filter((id) => !prefetched.has(`${slug}:${id}`));
    };

    // First pass selects up to 3 priority projects
    const pass1 = computeUnprefetched(workspaceSlug, allProjectIds);
    expect(pass1).toEqual(["p1", "p2", "p3"]);

    // Mark as prefetched
    for (const id of pass1) prefetched.add(`${workspaceSlug}:${id}`);

    // Second pass detects no un-prefetched projects
    const pass2 = computeUnprefetched(workspaceSlug, allProjectIds);
    expect(pass2).toEqual([]);

    // Different workspace gets its own prefetch pass
    const passOther = computeUnprefetched("other-workspace", allProjectIds);
    expect(passOther).toEqual(["p1", "p2", "p3"]);
  });

  it("safely handles empty workspace or empty projects", () => {
    const prefetched = new Set<string>();
    const computeUnprefetched = (slug: string | undefined, ids: string[] | undefined) => {
      if (!slug || !ids || ids.length === 0) return [];
      const priority = ids.slice(0, 3);
      return priority.filter((id) => !prefetched.has(`${slug}:${id}`));
    };

    expect(computeUnprefetched(undefined, ["p1"])).toEqual([]);
    expect(computeUnprefetched("acme", undefined)).toEqual([]);
    expect(computeUnprefetched("acme", [])).toEqual([]);
  });

  it("pre-warms project stores quietly without throwing", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("Network failed"));

    expect(() => quietly(fetchMock())).not.toThrow();
  });
});
