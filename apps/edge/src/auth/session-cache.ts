// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Caches validated sessions so authenticate() skips the hop to the single global AuthDO on most
// requests. A hit is served for up to ttlMs, so a logout or password change can take that long to
// reach an isolate that cached the session. Per-isolate and in-memory: losing it when Cloudflare
// recycles the isolate costs one extra getSession, never correctness.
export class SessionCache<T> {
  private readonly entries = new Map<string, { at: number; value: T }>();

  constructor(
    private readonly ttlMs: number,
    private readonly max: number,
    private readonly now: () => number = Date.now
  ) {}

  get(key: string): T | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (this.now() - hit.at >= this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: T): void {
    if (!this.entries.has(key) && this.entries.size >= this.max) {
      // Full and a new key: drop the oldest (insertion-order FIFO) to make room.
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, { at: this.now(), value });
  }

  delete(key: string): void {
    this.entries.delete(key);
  }
}
