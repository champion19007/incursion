// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// One hourly Cron Trigger drives the checks (the free plan allows five triggers per account,
// and preview and production each need their own):
// - every hour: free-plan usage and error spikes;
// - at 03:xx UTC: the restore test.
// Exports need no trigger: each Durable Object exports itself on its daily alarm.

import { authStub } from "../auth/stub";
import type { Env } from "../env";
import { checkErrors, checkUsage, sendAlert, type TOpsDeps } from "./alerts";
import { runRestoreTest } from "./restore-test";

export const RESTORE_TEST_HOUR_UTC = 3;

/**
 * Sums every object in the bucket and stores the total, correcting the running count that
 * uploads and backups keep (deletions are only seen here).
 * ponytail: one list call per 1,000 objects; past about 500,000 objects this nears the free
 * plan's 1,000 subrequests per run, and the recount should move into a Durable Object alarm.
 */
export const recountR2 = async (env: Env) => {
  let bytes = 0;
  let objects = 0;
  // Files under ws/<workspace id>/ also count toward that workspace's cap (instance settings).
  const byWorkspace: Record<string, number> = {};
  let cursor: string | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- each page needs the previous page's cursor
    const page = await env.FILES.list(cursor ? { cursor } : {});
    for (const object of page.objects) {
      bytes += object.size;
      const workspaceId = object.key.match(/^ws\/([^/]+)\//)?.[1];
      if (workspaceId) byWorkspace[workspaceId] = (byWorkspace[workspaceId] ?? 0) + object.size;
    }
    objects += page.objects.length;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const auth = authStub(env);
  await auth.setR2StoredBytes(bytes);
  await auth.setWorkspaceStoredBytes(byWorkspace);
  return { bytes, objects };
};

/** The hourly work: usage and errors every hour, the restore test and storage recount once a day. */
export const runScheduled = async (env: Env, deps: TOpsDeps) => {
  const tasks: [string, () => Promise<unknown>][] = [
    ["usage", () => checkUsage(env, deps)],
    ["errors", () => checkErrors(env, deps)],
  ];
  if (deps.now().getUTCHours() === RESTORE_TEST_HOUR_UTC) {
    tasks.push(["restore test", () => runRestoreTest(env, deps)], ["storage recount", () => recountR2(env)]);
  }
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
