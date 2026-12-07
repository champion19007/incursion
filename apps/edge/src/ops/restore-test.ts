// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The daily restore test. It picks one workspace at random, restores its newest export into a
// scratch Durable Object, compares row counts with the export, and wipes the scratch object.
// It also checks that the account database was exported recently, and that exports older than
// the 14-day lifecycle rule are gone. The result is written to backups/restore-tests/<day>.json;
// any problem sends an alert.

import { authStub } from "../auth/stub";
import type { Env } from "../env";
import { sendAlert, type TOpsDeps } from "./alerts";
import { countMismatches, utcDay } from "./backup";

const FRESH_HOURS = 26;
const RETENTION_DAYS = 14;
const HOUR_MS = 60 * 60 * 1000;

export type TRestoreTestResult = {
  day: string;
  ok: boolean;
  workspace?: { id: string; slug: string };
  backupKey?: string;
  mismatches?: { table: string; expected: number; actual: number }[];
  rows?: number;
  problems: string[];
};

const newest = async (bucket: R2Bucket, prefix: string) => {
  const listed = await bucket.list({ prefix });
  const objects = listed.objects.toSorted((a, b) => b.uploaded.getTime() - a.uploaded.getTime());
  return { newest: objects[0], all: objects };
};

export const runRestoreTest = async (
  env: Env,
  deps: TOpsDeps & { random?: () => number }
): Promise<TRestoreTestResult> => {
  const now = deps.now();
  const day = utcDay(now);
  const result: TRestoreTestResult = { day, ok: true, problems: [] };
  const isStale = (object: R2Object | undefined) =>
    !object || now.getTime() - object.uploaded.getTime() > FRESH_HOURS * HOUR_MS;
  const isExpired = (object: R2Object) =>
    now.getTime() - object.uploaded.getTime() > (RETENTION_DAYS + 1) * 24 * HOUR_MS;

  try {
    const auth = await newest(env.FILES, "backups/auth/");
    if (isStale(auth.newest))
      result.problems.push(`No export of the account database in the last ${FRESH_HOURS} hours.`);

    const workspaces = await authStub(env).listAllWorkspaces();
    const workspace = workspaces[Math.floor((deps.random ?? Math.random)() * workspaces.length)];
    if (workspace) {
      result.workspace = workspace;
      const exports = await newest(env.FILES, `backups/workspaces/${workspace.id}/`);
      if (exports.all.some(isExpired)) {
        result.problems.push(
          `Exports older than ${RETENTION_DAYS} days still exist: the R2 lifecycle rule on backups/ is missing.`
        );
      }
      if (isStale(exports.newest) || !exports.newest) {
        result.problems.push(`No export of workspace ${workspace.slug} in the last ${FRESH_HOURS} hours.`);
      } else {
        result.backupKey = exports.newest.key;
        const scratch = env.WORKSPACE.get(env.WORKSPACE.idFromName(`restore-test-${day}-${crypto.randomUUID()}`));
        try {
          const restored = await scratch.restoreBackup(exports.newest.key, "scratch");
          if (!restored.ok) {
            result.problems.push(`Restore failed: ${restored.code}.`);
          } else {
            result.mismatches = countMismatches(restored.value.expected, restored.value.actual);
            result.rows = Object.values(restored.value.actual).reduce((a, b) => a + b, 0);
            for (const m of result.mismatches) {
              result.problems.push(`Table ${m.table}: ${m.actual} rows restored, ${m.expected} in the export.`);
            }
          }
        } finally {
          await scratch.wipe();
        }
      }
    }
  } catch (error) {
    result.problems.push(
      `The restore test stopped with an error: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  result.ok = result.problems.length === 0;
  await env.FILES.put(`backups/restore-tests/${day}.json`, JSON.stringify(result, null, 2), {
    httpMetadata: { contentType: "application/json" },
  });
  if (!result.ok) {
    await sendAlert(
      env,
      "restore-test",
      "Restore test failed",
      `${result.problems.join("\n")}\n\nDetails: backups/restore-tests/${day}.json in R2.`,
      deps
    );
  }
  return result;
};
