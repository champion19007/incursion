# Operations runbook (Cloudflare edge)

Short procedures for `apps/edge`. The design is in [edge-rewrite.md](edge-rewrite.md); the
standing rules are in [AGENTS.md](../AGENTS.md). The temporary VM stack has its own guide in
[deploy/vm/README.md](../deploy/vm/README.md).

Items marked **(not built yet)** describe the planned procedure; edge-rewrite.md says which
phase builds them. Remove the marker in the pull request that builds each one.

Commands run from the repository root and need `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` set.

## Deploy

1. `pnpm install --frozen-lockfile`
2. `pnpm --filter=edge test` and `pnpm --filter=@plane/edge-sync test`. Both must pass.
3. Rebuild the web app for the edge backend, from an empty folder (old hashed files otherwise
   pile up in the upload): `rm -rf apps/web/build`, then
   `VITE_BACKEND=edge VITE_API_BASE_URL= pnpm turbo run build --filter=web`.
   Without `VITE_BACKEND=edge` the app talks to the Django API and nothing works on edge.
4. `pnpm --filter=edge deploy:preview`
5. Run the smoke tests against preview:
   - `node apps/edge/smoke/two-clients.mjs https://qwertyqas-edge-preview.<subdomain>.workers.dev`.
     It must print `joinMs` and `leaveMs` under 1000.
   - `node apps/edge/smoke/web-ui.mjs https://qwertyqas-edge-preview.<subdomain>.workers.dev`
     (needs Playwright). It must print `all passed`. Each run signs up two accounts, and sign-up
     allows 10 an hour per address.
6. `pnpm --filter=edge deploy:production`, then run step 5 against the production URL.

Schema migrations need no step: each Durable Object upgrades itself the first time it wakes on
the new code.

## Rollback

1. `pnpm --filter=edge exec wrangler deployments list --env production`, and note the last
   good version ID.
2. Check that the bad release didn't add a schema migration (look at `src/**/schema.ts` in its
   diff).
   - **No new migration:**
     `pnpm --filter=edge exec wrangler rollback <version-id> --env production`.
   - **New migration:** don't roll back. Older code refuses a newer database by design and
     would fail every request. Fix forward with a new release instead.
3. Run the smoke test against production.

## Restore a workspace **(not built yet: Phase 2)**

1. Find the export: `backups/workspaces/<workspace-id>/<date>.json.gz` in the R2 bucket.
   The workspace ID is on the workspace's settings page.
2. Run the restore command with that ID and date. It replaces the workspace's data, so
   connected clients reload and catch up.
3. Check the row counts it prints against the export's manifest.

To restore the AuthDO (users and sessions), use `backups/auth/<date>.json.gz` the same way.
Everyone will need to sign in again.

## Rotate secrets

Set each secret with `pnpm --filter=edge exec wrangler secret put <NAME> --env <preview|production>`.
Never paste a value into a file or a chat.

| Secret                                     | How                                                                                                                        | Effect                                                                  |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `SESSION_SECRET`                           | Generate one with `openssl rand -base64 48 \| pnpm --filter=edge exec wrangler secret put SESSION_SECRET --env production` | Everyone is signed out at once. Single-key by choice (simpler; rule 6). |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Create a new R2 API token, set both secrets, check that an upload works, then delete the old token                         | None for users                                                          |
| `RESEND_API_KEY` **(not built yet)**       | Create a new key in Resend, set it, send a test alert, delete the old key                                                  | None                                                                    |
| `CF_ANALYTICS_TOKEN` **(not built yet)**   | Create a new read-only Account Analytics token, set it, wait for the next hourly check, delete the old token               | None                                                                    |
| `CLOUDFLARE_API_TOKEN` (deploys)           | Create a new token, replace it wherever deploys run, delete the old one                                                    | None                                                                    |

Rotate immediately if a secret may have leaked. Otherwise, once a year.

## Alerts **(not built yet: Phase 2)**

Each alert is one email from Resend to `ALERT_EMAIL_TO`.

### Usage above 70% of a free-plan limit

Daily limits reset at 00:00 UTC.

1. Open the Cloudflare dashboard, then **Workers & Pages**, then **Analytics**, and find what
   is growing.
2. Check by type:
   - **Worker or Durable Object requests:** look for a client loop, such as reconnects or
     repeated sync. Check the error-spike email too, because a failing client often retries.
   - **Durable Object GB-seconds:** look for an object kept awake, usually a WebSocket client
     sending application messages instead of runtime-answered pings.
   - **Storage (Durable Objects or R2):** check for leftover restore-test objects, and that the
     `backups/` lifecycle rule is active.
3. If the cause is real growth, plan the move to Workers Paid ($5/month) **with the owner**.
   It is a paid service, so ask first.

### Error spike

1. Dashboard, then **Workers & Pages**, then `qwertyqas-edge`, then **Logs**. Filter to errors
   from the last hour.
2. If a release in the last few hours caused it, roll back (above).
3. Otherwise, fix forward. Add a test that reproduces the error in the same pull request.

### Restore test failed, or nightly export missing

1. Open the result in `backups/restore-tests/<date>.json` in R2. It names the workspace and
   the tables whose counts differ.
2. Treat it as urgent: until it is fixed, a real restore may also fail.
3. Rerun the export for that workspace, then the restore test. If it still fails, the export
   or restore code has a bug. Fix it with a test that reproduces it.

## Dependency update pull requests

Dependabot opens grouped pull requests monthly. Minor and patch updates merge automatically
once every required check passes.

- **One is red:** open the failing check.
  - If `pnpm install --frozen-lockfile` failed on a catalog package, it's a known Dependabot
    bug (listed in `.github/dependabot.yml`): close the pull request.
  - Otherwise, the update breaks something. Pin the old version in the catalog, or fix the
    code with a test, in a normal pull request.
- **Catalog failures keep recurring:** the fallback is Renovate, a third-party GitHub app.
  Ask the owner before installing it.
- **Major updates** never merge automatically. Read the changelog, run the tests, and merge
  by hand.

## Users can't sign in by email (`email_quota_exhausted` or `rate_limited`)

- **`email_quota_exhausted`:** today's email cap (`MAIL_DAILY_LIMIT`, default 90) is used up.
  The counter resets at 00:00 UTC.
  1. Check Resend's dashboard for unusual volume, which would suggest abuse.
  2. If the volume is genuine, raise `MAIL_DAILY_LIMIT` in `wrangler.jsonc` and deploy. Stay
     under Resend's 100 a day on the free tier; going above it is a paid plan, so ask the owner.
- **`rate_limited`:** one IP made too many logins, sign-ups or magic-link requests. The limits
  are in `IP_LIMITS` in `apps/edge/src/auth/auth-do.ts` and reset within 15 to 60 minutes.
  Several people behind one office IP can hit them; if that's real use, raise the limit in
  code, with a test.

## A screen fails or shows "not available yet" (web app on edge)

1. In the affected browser, open the developer console and run
   `localStorage.setItem("qwertyqas:edge-debug", "1")`, then reload. Every API call the app makes
   is logged as `[edge] METHOD path body status`.
2. `[edge] not available yet: ...` means the screen uses a feature edge does not have yet. The
   list of what exists is in [edge-rewrite.md](edge-rewrite.md), "The web app on edge". This is
   expected until that feature's phase.
3. A `4xx` with a `code` (for example `project_admin_required`) is the server refusing the
   change under the permission rules; the change has been undone in the browser.
4. Data looks stale or wrong in one browser only: sign out and back in. Signing out deletes
   that browser's copy, and signing in loads a fresh one. Unsent offline edits in that browser are
   lost, so do this only after it has been online.
5. Turn logging off with `localStorage.removeItem("qwertyqas:edge-debug")`.
