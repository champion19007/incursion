// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Self-hosted entry point: the same Worker, run on workerd instead of Cloudflare. It swaps the
// three Cloudflare-only bindings for local stand-ins and leaves the app code untouched:
// - FILES (R2)        -> FilesDO, files in SQLite on the data volume (files.ts);
// - ASSETS            -> a disk service holding the web build (assets.ts);
// - the hourly cron   -> CronDO, a Durable Object alarm that re-arms itself.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../src/env";
import worker, { AuthDO as CloudAuthDO, WorkspaceDO as CloudWorkspaceDO } from "../src/index";
import { defaultDeps } from "../src/ops/alerts";
import { runScheduled } from "../src/ops/scheduled";
import { staticAssets } from "./assets";
import { FilesDO, filesBucket, filesStub } from "./files";

export { FilesDO };

type TSelfHostEnv = Omit<Env, "FILES" | "ASSETS"> & {
  FILES_STORE: DurableObjectNamespace<FilesDO>;
  STATIC: Fetcher;
  CRON: DurableObjectNamespace<CronDO>;
  CLIENT_IP_HEADER?: string;
};

const DEFAULT_SOURCE_URL = "https://github.com/champion19007/incursion";

const wrapped = new WeakMap<object, Env>();
/** The env the app expects, built once per isolate from workerd's bindings. */
const appEnv = (env: TSelfHostEnv): Env => {
  let result = wrapped.get(env);
  if (!result) {
    result = {
      ...env,
      SOURCE_URL: env.SOURCE_URL || DEFAULT_SOURCE_URL,
      SELF_HOSTED: "1",
      FILES: filesBucket(env.FILES_STORE),
      ASSETS: staticAssets(env.STATIC),
    } as Env;
    wrapped.set(env, result);
  }
  return result;
};

export class AuthDO extends CloudAuthDO {
  constructor(ctx: DurableObjectState, env: TSelfHostEnv) {
    super(ctx, appEnv(env));
  }
}

export class WorkspaceDO extends CloudWorkspaceDO {
  constructor(ctx: DurableObjectState, env: TSelfHostEnv) {
    super(ctx, appEnv(env));
  }
}

const HOUR_MS = 60 * 60 * 1000;
/** On Cloudflare the bucket's lifecycle rule deletes `backups/` after 14 days (docs/operations.md). */
const BACKUP_RETENTION_MS = 14 * 24 * HOUR_MS;
/** Minute 7 of the next hour, like the Cloudflare trigger "7 * * * *". */
export const nextRun = (now: number) => {
  const thisHour = Math.floor(now / HOUR_MS) * HOUR_MS + 7 * 60 * 1000;
  return thisHour > now ? thisHour : thisHour + HOUR_MS;
};

/** Stands in for the hourly Cron Trigger, and for the R2 lifecycle rule on `backups/`. */
export class CronDO extends DurableObject<TSelfHostEnv> {
  async start() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(nextRun(Date.now()));
  }

  override async alarm() {
    try {
      await filesStub(this.env.FILES_STORE).expire("backups/", Date.now() - BACKUP_RETENTION_MS);
      await runScheduled(appEnv(this.env), defaultDeps());
    } finally {
      await this.ctx.storage.setAlarm(nextRun(Date.now()));
    }
  }
}

/**
 * The app rate-limits by `cf-connecting-ip`, which only Cloudflare sets. Here it is taken from the
 * header the reverse proxy writes (X-Real-IP by default: Caddy as configured, ingress-nginx and
 * Traefik), and always overwritten, so a client cannot pick its own.
 */
export const withClientIp = <R extends Request>(request: R, header = "x-real-ip"): R => {
  const headers = new Headers(request.headers);
  headers.set("cf-connecting-ip", request.headers.get(header) ?? "unknown");
  return new Request(request, { headers }) as R;
};

let cronStarted = false;

export default {
  async fetch(request, env, ctx) {
    if (!cronStarted) {
      cronStarted = true;
      ctx.waitUntil(env.CRON.get(env.CRON.idFromName("cron")).start());
    }
    return worker.fetch(withClientIp(request, env.CLIENT_IP_HEADER || undefined), appEnv(env));
  },
} satisfies ExportedHandler<TSelfHostEnv>;
