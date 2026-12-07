// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { SessionCache } from "../src/auth/session-cache";

// A controllable clock so TTL expiry is deterministic, not wall-clock-dependent.
const clock = () => {
  let t = 0;
  return { now: () => t, advance: (ms: number) => (t += ms) };
};

describe("SessionCache", () => {
  it("returns a value within the TTL and nothing after it", () => {
    const c = clock();
    const cache = new SessionCache<string>(1000, 10, c.now);
    cache.set("a", "alice");
    expect(cache.get("a")).toBe("alice");
    c.advance(999);
    expect(cache.get("a")).toBe("alice");
    c.advance(1);
    expect(cache.get("a")).toBeUndefined();
  });

  it("evicts the oldest entry when full", () => {
    const c = clock();
    const cache = new SessionCache<number>(1000, 2, c.now);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3); // over capacity: "a" (oldest) is dropped
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(2);
    expect(cache.get("c")).toBe(3);
  });

  it("updating an existing key does not evict another", () => {
    const c = clock();
    const cache = new SessionCache<number>(1000, 2, c.now);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("a", 11); // not a new key, so nothing is evicted
    expect(cache.get("a")).toBe(11);
    expect(cache.get("b")).toBe(2);
  });

  it("delete removes an entry", () => {
    const cache = new SessionCache<string>(1000, 10);
    cache.set("a", "alice");
    cache.delete("a");
    expect(cache.get("a")).toBeUndefined();
  });
});
