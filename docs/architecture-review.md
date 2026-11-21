# Architecture and system-error review

Review date: 2026-11-04, on `claude/edge-rewrite`. It covers the edge rewrite (`apps/edge`),
the temporary Django and VM stack, and the repository checks. AGENTS.md's standing priorities
(cost and maintenance) are the yardstick.

## System checks run

| Check                                                  | Result                                                                                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile`                       | OK. The "lockfile does not satisfy apps/admin" warning came from stale `node_modules` after branch switches, not the lockfile.                               |
| `pnpm turbo run check` (format, lint, types; 63 tasks) | All pass, with no errors. There are lint warnings in the inherited Plane apps: web 753 (below its configured limit), space 50, admin 13, live 4. Edge has 0. |
| Edge tests (`pnpm --filter=edge test`)                 | 76 pass, including the 5 new tests below.                                                                                                                    |
| Django suite, with the CI job's exact environment      | 819 pass, in two clean runs. Earlier failures were environment configuration (`EMAIL_HOST`, the API-key rate limit), not code.                               |
| CI on PR #2 (VM stack)                                 | 9 of 9 green on `351c417`.                                                                                                                                   |

## Problems found and fixed (edge, Phase 1 code)

1. **Login spraying could stall sign-in for everyone.**
   - The lock-out was per email address only.
   - Logins for unknown addresses still spend the full hash time (deliberate, so timing
     doesn't reveal accounts), and all auth runs in one global Durable Object.
   - A client cycling through addresses could keep that object busy for everyone.
   - **Fix:** a per-IP limit of 30 logins per 15 minutes, checked _before_ any hashing.
2. **Unlimited magic-link emails across addresses.**
   - Only 5 links per address were enforced, so one client could drain Resend's free 100 emails
     a day and harm the sending domain's reputation.
   - **Fix:** a per-IP limit of 10 requests per 15 minutes, and a daily send cap
     (`MAIL_DAILY_LIMIT`, default 90) that returns `503 email_quota_exhausted`.
3. **Sign-up spam.** **Fix:** a per-IP limit of 10 sign-ups per hour.
4. **Tables that only grew.**
   - Expired sessions, stale lock-out rows and rate counters were never deleted.
   - **Fix:** a daily cleanup alarm in the AuthDO. It keeps revoked sessions for 7 days for audit.

These need a new table, delivered as AuthDO schema migration 2. It applies automatically when
the object wakes (rule 3). Tests are in `apps/edge/test/abuse.test.ts`:

- `stops a login spray across many addresses from one IP`
- `limits sign-ups per IP`
- `limits magic-link requests per IP, across different addresses`
- `stops sending once the day's quota is used, without creating a link`
- `removes expired and long-revoked sessions, stale lock-outs and old counters, then reschedules`

The client IP comes from `cf-connecting-ip`, which Cloudflare sets and clients cannot forge.

## Design recommendations (not done; your call)

|   # | Topic                            | Today                                                                                                                                                | Recommendation                                                                                                                                                                                                                                                                                                         | Why not done now                                                                                |
| --: | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
|   1 | AuthDO calls per HTTP request    | Each authenticated HTTP request checks its session in the global AuthDO. Workspace routes also look up the slug there, so up to 2 calls per request. | **Keep for now.** After Phase 2, nearly all traffic is sync messages on an already-authenticated WebSocket, so HTTP calls are rare. If the usage alert shows AuthDO load, switch to 15-minute access tokens checked in the Worker, with refresh through the AuthDO. That revokes within 15 minutes instead of at once. | It changes revocation behaviour and adds code (rule 6).                                         |
|   2 | One global AuthDO                | One object in one location handles all auth.                                                                                                         | Fine for one team. If it ever matters, shard users by email hash into several AuthDOs.                                                                                                                                                                                                                                 | Not needed at this size.                                                                        |
|   3 | Security headers on the web app  | API responses set `no-store` and `nosniff`; static assets set none.                                                                                  | Add a `_headers` file: `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and a Content-Security-Policy.                                                                                                                                                                                                       | A CSP must be checked against the Plane web build's inline scripts first, or it breaks the app. |
|   4 | Workspace addressed by slug      | The Worker resolves slug to ID in the AuthDO for each workspace request.                                                                             | Have the client use the workspace ID in API and WebSocket paths, keeping the slug only for display. This saves one AuthDO call per request.                                                                                                                                                                            | Easy to do in Phase 2, when the client is wired to edge.                                        |
|   5 | Preview `APP_ORIGIN` placeholder | `wrangler.jsonc` contains `<account-subdomain>`.                                                                                                     | Set the real workers.dev URL before the first preview deploy, or every write will fail the Origin check.                                                                                                                                                                                                               | Needs your Cloudflare account.                                                                  |
|   6 | Uploads on the VM stack          | Plane uses presigned POST, which R2 doesn't support (PR #2, problem 1).                                                                              | Edge already uses presigned PUT. For the VM, use Oracle Object Storage or S3, or accept that uploads wait for edge.                                                                                                                                                                                                    | Your storage decision is pending.                                                               |
|   7 | Web lint warnings (753)          | Inherited from Plane; under the package's limit.                                                                                                     | Leave them. The web UI is rewired in Phase 2, and fixing them in a frozen front end is maintenance with no user gain (rule 6).                                                                                                                                                                                         |                                                                                                 |

## Architecture as built

```mermaid
flowchart LR
  B[Browser: web app + OPFS SQLite cache] -->|static, free| A[Workers Static Assets]
  B -->|/api/* HTTPS| W[Router Worker: auth check, routing, Origin check]
  B <-->|WebSocket, hibernating| WS[Workspace DO: SQLite per workspace]
  W --> AU[AuthDO: users, sessions, rate limits, workspace index]
  W --> WS
  WS -->|member index| AU
  W -->|presigned PUT/GET| R2[(R2)]
  B -->|upload/download direct| R2
  AU -. daily alarm .-> AU
```
