/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSyncScheduler } from "./scheduler";

const noop = () => undefined;

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";
  setVisibility(state: DocumentVisibilityState) {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

const setup = () => {
  const doc = new FakeDocument();
  const win = new EventTarget();
  const run = vi.fn(async () => undefined);
  const scheduler = createSyncScheduler({
    run,
    intervalMs: 60_000,
    minGapMs: 5_000,
    doc: doc as unknown as Document,
    win: win as unknown as Window,
  });
  return { doc, win, run, scheduler };
};

describe("sync scheduler", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs every 60 seconds while visible", async () => {
    const { run, scheduler } = setup();
    scheduler.start();
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(3);
    scheduler.stop();
  });

  it("does not poll while hidden and syncs as soon as the tab is visible again", async () => {
    const { doc, run, scheduler } = setup();
    scheduler.start();
    doc.setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(run).not.toHaveBeenCalled();

    doc.setVisibility("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it("syncs on focus, but not twice within the minimum gap", async () => {
    const { win, run, scheduler } = setup();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(6_000);
    win.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    win.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it("never overlaps runs and stops cleanly", async () => {
    const { win, scheduler } = setup();
    let release: () => void = noop;
    const slow = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    const doc = new FakeDocument();
    const s = createSyncScheduler({ run: slow, intervalMs: 1_000, minGapMs: 0, doc: doc as never, win: win as never });
    s.start();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(slow).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(slow).toHaveBeenCalledTimes(2);

    s.stop();
    release();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(slow).toHaveBeenCalledTimes(2);
    expect(s.isRunning()).toBe(false);
    scheduler.stop();
  });
});
