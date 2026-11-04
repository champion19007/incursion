/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export type TSchedulerDeps = {
  /** One sync pass. Never run concurrently by the scheduler. */
  run: () => Promise<unknown>;
  intervalMs?: number;
  /** Ignore focus events this soon after the previous run (focus and visibilitychange fire together). */
  minGapMs?: number;
  doc?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  win?: Pick<Window, "addEventListener" | "removeEventListener">;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

export type TSyncScheduler = { start: () => void; stop: () => void; isRunning: () => boolean };

/**
 * Re-syncs when the tab regains focus or becomes visible, and every intervalMs while it
 * is visible. Nothing runs while the tab is hidden.
 */
export const createSyncScheduler = ({
  run,
  intervalMs = 60_000,
  minGapMs = 1_000,
  doc = typeof document !== "undefined" ? document : undefined,
  win = typeof window !== "undefined" ? window : undefined,
  now = () => Date.now(),
  setTimer = (fn, ms) => setInterval(fn, ms),
  clearTimer = (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
}: TSchedulerDeps): TSyncScheduler => {
  let timer: unknown;
  let started = false;
  let inFlight = false;
  let lastRun = 0;

  const visible = () => !doc || doc.visibilityState === "visible";

  const tick = async (force = false) => {
    if (!started || inFlight || !visible()) return;
    if (!force && now() - lastRun < minGapMs) return;
    inFlight = true;
    lastRun = now();
    try {
      await run();
    } catch {
      // A failed pass is retried on the next tick or focus.
    } finally {
      inFlight = false;
    }
  };

  const startTimer = () => {
    if (timer === undefined) timer = setTimer(() => void tick(true), intervalMs);
  };
  const stopTimer = () => {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
  };

  const onVisibility = () => {
    if (visible()) {
      startTimer();
      void tick();
    } else {
      stopTimer();
    }
  };
  const onFocus = () => void tick();

  return {
    start: () => {
      if (started) return;
      started = true;
      lastRun = now();
      doc?.addEventListener("visibilitychange", onVisibility);
      win?.addEventListener("focus", onFocus);
      if (visible()) startTimer();
    },
    stop: () => {
      if (!started) return;
      started = false;
      stopTimer();
      doc?.removeEventListener("visibilitychange", onVisibility);
      win?.removeEventListener("focus", onFocus);
    },
    isRunning: () => started,
  };
};
