// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// One hourly Cron Trigger drives the checks (the free plan allows five triggers per account,
// and preview and production each need their own):
// - every hour: free-plan usage and error spikes;
// - at 03:xx UTC: the restore test.
// Exports need no trigger: each Durable Object exports itself on its daily alarm.

import type { Env } from "../env";
import { checkErrors, checkUsage, sendAlert, type TOpsDeps } from "./alerts";
import { runRestoreTest } from "./restore-test";

export const RESTORE_TEST_HOUR_UTC = 3;

export const runScheduled = async (env: Env, deps: TOpsDeps) => {
  const tasks: [string, () => Promise<unknown>][] = [
    ["usage", () => checkUsage(env, deps)],
    ["errors", () => checkErrors(env, deps)],
  ];
  if (deps.now().getUTCHours() === RESTORE_TEST_HOUR_UTC) tasks.push(["restore test", () => runRestoreTest(env, deps)]);
  const outcomes: Record<string, unknown> = {};
  for (const [name, task] of tasks) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one at a time keeps subrequests well under the limit
      outcomes[name] = await task();
    } catch (error) {
      console.error(`scheduled ${name} failed`, error);
      outcomes[name] = { error: String(error) };
      // oxlint-disable-next-line no-await-in-loop -- reporting the failure of the task above
      await sendAlert(
        env,
        `check-failed-${name.replaceAll(" ", "-")}`,
        `Scheduled ${name} check failed`,
        String(error),
        deps
      ).catch((alertError) => console.error("alert failed", alertError));
    }
  }
  // One line per run in the Worker logs (dashboard, Observability), so a silent check is visible.
  console.log(`[scheduled] ${deps.now().toISOString()} ${JSON.stringify(outcomes).slice(0, 1000)}`);
  return outcomes;
};
