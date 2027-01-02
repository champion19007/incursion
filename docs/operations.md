# Operations runbook

Short procedures for `apps/edge`. The design is in [architecture.md](architecture.md).
Self-hosting on your own server or Kubernetes is in [self-hosting.md](self-hosting.md).

Commands run from the repository root and need `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` set, except "Run it locally", which needs no account.

## Run it locally

Runs the whole app on your computer: the web app, the Worker, the Durable Objects and R2, all
simulated by `wrangler dev`. No Cloudflare account, token or internet service is needed.

1. Install Node.js 22.18 or later, and pnpm 11 (`corepack enable` installs the version the
   repository names).
2. From the repository root: `pnpm install`, then `pnpm turbo run build --filter="./packages/*"`.
3. `pnpm --filter=edge dev:local`. The first run:
   - creates `apps/edge/.dev.vars` with a random local session secret (git-ignored);
   - builds the web app for the edge backend (a few minutes);
   - starts the Worker.
4. When the terminal says `Ready on http://127.0.0.1:8787`, open that address and sign up.
   Use `127.0.0.1`, not `localhost`: the Worker accepts changes (signing in included) only from
   that exact address.
5. To try sharing and live updates, sign up a second person in a private window. Add them in
   the workspace's members settings, then to the project.
6. Optional, to have something to look at: with the app running, in a second terminal run
   `pnpm --filter=edge seed:local`. It creates the workspace "Demo Co" with two projects,
   sprints, an epic with stories, estimates, goals, a risk board, time, a budget and today's
   burndown point. Sign in as `alice@example.com` (admin), `bob@example.com` (member) or
   `carol@example.com` (guest); the password for all three is `Demo-Password-2026`.
7. After changing code: rerun step 3. Use `pnpm --filter=edge dev:local --no-build` when only
   `apps/edge` changed.

Good to know:

- Data stays in `apps/edge/.wrangler/state` between runs. Stop the Worker and delete that folder
  to start empty.
- Magic-link sign-in emails are printed in the terminal, not sent.
- Sign-up allows 10 a hour from one address; deleting the state folder resets that too.
- To see every call the app makes, see "A screen fails" below.
- `node apps/edge/smoke/web-ui.mjs` runs the browser smoke test against the running app (needs
  Playwright with Chromium).

## First-time setup (each environment)

Do these once, before any real data. `<env>` is `preview` or `production`; the bucket is
`incursion-files-preview` or `incursion-files`.

1. **Create the bucket:** `pnpm --filter=edge exec wrangler r2 bucket create <bucket>`.
2. **Backups expire after 14 days:**
   `pnpm --filter=edge exec wrangler r2 bucket lifecycle add <bucket> backups-14d backups/ --expire-days 14`
3. **Email (Resend):** verify your sending domain in Resend, then:
   - `wrangler secret put RESEND_API_KEY --env <env>`;
   - set the vars `MAIL_MODE = "resend"` and `MAIL_FROM = "Incursion <noreply@your-domain>"` in
     `apps/edge/wrangler.jsonc` for that environment.
4. **Alert recipient:** `wrangler secret put ALERT_EMAIL_TO --env <env>`.
5. **Usage and error checks:**
   - Create an API token with only **Account Analytics: Read**.
   - Run `wrangler secret put CF_ANALYTICS_TOKEN --env <env>`.
   - Set the var `CF_ACCOUNT_ID` in `wrangler.jsonc`.
6. Deploy (below). Then sign in as the instance admin (the first account created) and check the
   setup:
   - `curl -H "authorization: Bearer $TOKEN" https://<host>/api/admin/safety-nets` must show
     `email`, `alertRecipient` and `analytics` all `true`.
   - Get `$TOKEN` from `POST /api/auth/login`, under "Admin calls" below.
   - Send a test alert (below) and check it arrives.
7. The next day, check that the usage check works: the Worker logs (dashboard, Workers,
   `incursion-edge`, Logs) show one `[scheduled]` line an hour, with no `failures`.
   - If a check reports an unknown field, Cloudflare renamed an analytics field.
   - Find the new name in the GraphQL API Explorer (graphql.cloudflare.com/explorer).
   - Fix it in `apps/edge/src/ops/alerts.ts`, with its test.

Optional: push notifications need two VAPID keys; see [push-notifications.md](push-notifications.md).

## Limits on Cloudflare

These keep an instance within Cloudflare's free amounts. A
[server of your own](self-hosting.md#docker) doesn't have the first two.

- One person can own up to 10 workspaces (`MAX_OWNED_WORKSPACES` in `apps/edge/src/auth/auth-do.ts`).
- Uploads stop at 8 GB stored; see [Uploads fail](#uploads-fail-with-storage_full-507-or-backup-skipped-alerts).
- One file can be up to 25 MB.

## Google sign-in and Gmail sending

One Google OAuth client gives "Continue with Google" on the sign-in screen and, optionally, sends
app email (invites, digests, sign-in links) from a Gmail account instead of Resend. No domain is
needed. Code: `apps/edge/src/auth/google.ts`.

1. Google Cloud Console: create a project, then **APIs & Services → OAuth consent screen**
   (External; add yourself as a test user while it is in testing).
2. **Credentials → Create credentials → OAuth client ID**, type **Web application**. Authorized
   redirect URI: `https://<host>/api/auth/google/callback` (the exact `APP_ORIGIN` plus that path).
3. Put the client ID in `wrangler.jsonc` as `GOOGLE_CLIENT_ID` for the environment, and store the
   secret yourself: `pnpm --filter=edge exec wrangler secret put GOOGLE_CLIENT_SECRET --env <env>`.
   Deploy. The Google button appears once both are set.
4. For Gmail sending, also enable the **Gmail API** in the project, then, signed in as an instance
   admin, open `https://<host>/api/auth/google/start?purpose=gmail` and approve "send email".
   Set `MAIL_MODE` to `"gmail"` and deploy. A personal Gmail account sends about 500 emails a day;
   keep `MAIL_DAILY_LIMIT` below that.

### "Google hasn't verified this app"

"Continue with Google" never shows this warning: it asks only for a name and email address. "Connect
Gmail" does, because sending mail (`gmail.send`) is a sensitive permission and Google shows the
warning until it has reviewed the Google Cloud project. No code can remove it. Only the instance
admin who connects Gmail sees it, once.

- **For yourself:** choose **Advanced**, then **Go to … (unsafe)**. It is your own project, and the app
  can only send mail with it.
- **Stop the connection from ending every seven days:** under **Google Auth Platform → Audience**,
  choose **Publish app**, so the status is "In production". While it is "Testing", Google ends the
  permission after seven days. Connect Gmail again after publishing.
- **Remove the warning for good:** ask Google to review the project.
  1. **Branding**: app name, support email, home page and privacy policy (`https://<host>/privacy`,
     which has the Google data section the review asks for). The app's own address does not pass as the
     home page, because it opens on sign-in: Google wants a public page that says what the app does and
     links to the same privacy policy.
  2. Both pages must be on a domain you own, proven in Google Search Console with an account that owns
     the project. Plan on a domain of your own: Google may not accept a shared one like `*.workers.dev`.
  3. **Data access**: add `.../auth/gmail.send` and say it sends the app's own emails (invitations,
     sign-in links, summaries).
  4. **Verification center**: submit, with a short video of "Connect Gmail" from start to finish.
- **Without Gmail:** set `MAIL_MODE` to `"resend"` with a domain of your own; then nobody meets Google's
  screen. A Google Workspace account can also mark the project **Internal**, which has no review.

`ALLOW_GOOGLE_SIGNUP: "1"` lets any Google-verified address create an account even while `ALLOW_SIGNUP` is `"0"`. Set it to `"0"` to make Google sign in existing accounts only.

**Sign-up for the startup pilot:** production has `ALLOW_SIGNUP: "1"`, so anyone can create an account
and workspace with email and password or with Google. To close it, set `"ALLOW_SIGNUP": "0"` in the
production `vars` of `apps/edge/wrangler.jsonc` and deploy; invited addresses can still sign up.
"Forgot password" emails a one-time sign-in link; signed in by it, the person sets a new password in
their profile.

## GitHub sign-in

"Continue with GitHub" uses a GitHub OAuth app. GitHub gives the account's primary email, and only
if GitHub has verified it; that address signs in the matching account, or creates one when
`ALLOW_SIGNUP` allows. Code: `apps/edge/src/auth/github.ts`.

1. github.com → **Settings → Developer settings → OAuth Apps → New OAuth App** (or the same under an
   organization). Homepage URL: `APP_ORIGIN`. Authorization callback URL:
   `https://<host>/api/auth/github/callback`.
2. Put the client ID in `wrangler.jsonc` as `GITHUB_OAUTH_CLIENT_ID` for the environment, then
   **Generate a new client secret** and store it yourself:
   `pnpm --filter=edge exec wrangler secret put GITHUB_OAUTH_CLIENT_SECRET --env <env>`.
3. Deploy. The GitHub button appears once both are set.

The same OAuth app lets people choose from their own repositories when they connect one to a project
(**Choose from my repositories**). It asks for the `repo` scope, the only one that lists private repositories. The names
are read once and kept sealed for that person, and the access is revoked straight away. An organization that
restricts OAuth apps has to approve this one before its repositories are listed. **Connect** then asks the
same way, adds the project's webhook to the repository (only the repository's admins can) and revokes the
access again; people can still add the webhook by hand. Code:
`apps/edge/src/auth/repositories.ts`.

## GitLab sign-in

"Continue with GitLab" uses a gitlab.com OAuth application. GitLab gives the account's primary email; it
signs someone in only once GitLab has confirmed that address. Code: `apps/edge/src/auth/gitlab.ts`.

1. gitlab.com → **Preferences → Applications → Add new application**. Redirect URI:
   `https://<host>/api/auth/gitlab/callback`. Tick **Confidential** and the **read_user**
   and **read_api** scopes. Sign-in asks only for read_user; **Connect GitLab**, which lists a person's own
   projects to choose from, asks for read_api. Without it that button fails and sign-in still works.
2. Put the Application ID in `wrangler.jsonc` as `GITLAB_OAUTH_CLIENT_ID` for the environment, then store the
   secret yourself: `pnpm --filter=edge exec wrangler secret put GITLAB_OAUTH_CLIENT_SECRET --env <env>`.
3. Deploy. The GitLab button appears once both are set.

## Slack and Discord channels in one approval

Optional. Without it, people paste a channel's webhook address, as before. With it, the Integrations
page has a Connect button: the person picks a channel at Slack or Discord and approves.

1. Slack: create an app at <https://api.slack.com/apps>, and under **OAuth & Permissions** add the
   redirect URL `<your address>/api/connect/slack/callback` and the bot scope `incoming-webhook`. To
   offer it to other Slack workspaces, turn on public distribution.
2. Discord: create an application at <https://discord.com/developers/applications>, and under **OAuth2**
   add the redirect `<your address>/api/connect/discord/callback`.
3. Put the client IDs in `wrangler.jsonc` as `SLACK_CLIENT_ID` and `DISCORD_CLIENT_ID`, then store the
   secrets yourself: `pnpm --filter=edge exec wrangler secret put SLACK_CLIENT_SECRET --env <env>`, and
   `DISCORD_CLIENT_SECRET`.

`SLACK_APP_URL` is separate: the install address of a Slack app that works with your server. When it is
set, the Integrations page shows it.

## Google, GitHub and GitLab sign-in on your own computer

`pnpm --filter=edge dev:local` shows all three buttons, and a button without keys opens a page that says
so. To make one work, add its client ID and secret, under the names above, to `apps/edge/.dev.vars` (never
committed), allow the address `http://127.0.0.1:8787/api/auth/<google|github|gitlab>/callback` at that
provider, and start the server again. A GitHub OAuth app takes one address, so make a second app for this.

## Instance admins

Set the admins before anyone signs up: with sign-up open, the first account on a fresh instance
becomes its admin unless a list is set. With a list, only listed addresses are admins. Store a
comma-separated list of addresses (a secret, so they stay out of the repository):
`pnpm --filter=edge exec wrangler secret put INSTANCE_ADMIN_EMAILS --env <env>`, then deploy. Listed
accounts become admins when the auth object next starts, and a listed address that signs up later
is an admin from the start. Removing an address does not take admin away; do that in the database.

## Admin calls

The operations below are API calls by an instance admin. They work the same on preview and
production:

```bash
HOST=https://<host>
TOKEN=$(curl -s -H "origin: $HOST" -H "content-type: application/json" \
  -d '{"email":"<admin email>","password":"<password>"}' $HOST/api/auth/login | jq -r .token)
admin() { curl -s -H "origin: $HOST" -H "authorization: Bearer $TOKEN" -H "content-type: application/json" "$@"; }
```

The `origin` header is required on every call that changes something. If the admin has two-factor
sign-in, add `"code":"<code from the app>"` to the login call; each code works once.

## Deploy

1. `pnpm install --frozen-lockfile`
2. `pnpm --filter=edge test` and `pnpm --filter=@incursion/edge-sync test`. Both must pass.
3. Rebuild the web app for the edge backend, from an empty folder (old hashed files otherwise
   pile up in the upload): `rm -rf apps/web/build`, then
   `VITE_BACKEND=edge VITE_API_BASE_URL= pnpm turbo run build --filter=web`.
   Without `VITE_BACKEND=edge` nothing works.
4. `pnpm --filter=edge deploy:preview`
5. Run the smoke tests against preview:
   - `node apps/edge/smoke/two-clients.mjs https://incursion-edge-preview.<subdomain>.workers.dev`.
     It must print `joinMs` and `leaveMs` under 1000.
   - `node apps/edge/smoke/web-ui.mjs https://incursion-edge-preview.<subdomain>.workers.dev`
     (needs Playwright). It must print `all passed`. Each run signs up two accounts, and sign-up
     allows 10 an hour per address.
6. `pnpm --filter=edge deploy:production`, then open the production URL signed out and check that
   the new build loads. Never run the smoke tests against production: they sign up accounts.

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

## Backups and restore

Each workspace and the account database export themselves to R2 once a day; exports are kept
14 days and tested by the daily restore test. The format, the schedule and every restore step
(a workspace, the account database, a deleted workspace) are in [backups.md](backups.md).

## Provisioning

A server you run (a chat integration, for example) can create workspaces and accounts, so its users do
not have to. It is off until `PROVISIONING_KEY` is set, a secret of at least 32 characters
(`openssl rand -base64 48`), which the server sends as `x-provisioning-key`. It is server to server:
never put it in a browser or an app people install.

- `POST /api/provision/workspaces` with `{ name, service, owner: { email, displayName } }` makes a
  workspace owned by that person, plus a service account named `service` that is an admin of this
  workspace only. It returns `{ workspace, owner, token }`; `token` is the service account's API token.
- `POST /api/workspaces/<slug>/members` with that token **and** the key also accepts an address with
  no account (`{ email, displayName, role }`) and makes one.

Accounts made this way have no password and get no notification emails until they turn them on. The
person opens theirs by signing in with an email link, Google, GitHub or GitLab. An address whose account
was created with a password is refused with `password_account` until its owner has signed in one of those
ways once, because password sign-up does not check that the address is theirs.

If the key leaks, set a new one: the old one stops working at once. Workspace tokens already given out
keep working.

## Rotate secrets

Set each secret with `pnpm --filter=edge exec wrangler secret put <NAME> --env <preview|production>`.
Never paste a value into a file or a chat.

| Secret                                     | How                                                                                                                            | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_SECRET`                           | Generate one with `openssl rand -base64 48 \| pnpm --filter=edge exec wrangler secret put SESSION_SECRET --env production`     | Everyone is signed out at once, and every provider connection gets a new webhook secret: remove and re-add each connection, then paste its new secret into GitHub, GitLab or Bitbucket. Slack connections stop posting (their stored address can no longer be decrypted): remove and re-add each with its Slack webhook address. Webhooks (Settings > Webhooks) stop sending for the same reason: delete and re-create each, then give the receiver its new secret. Single-key by choice (simpler; rule 6). |
| `RSA_SIGNING_KEY`, `RSA_SEALING_KEY`       | Move the current value to `<NAME>_PREVIOUS`, set a new one, and delete `<NAME>_PREVIOUS` later; see [rsa-keys.md](rsa-keys.md) | None while `<NAME>_PREVIOUS` is set. Setting a new signing key without it signs everyone out; a new sealing key without it makes secrets sealed with the old one unreadable, as for `SESSION_SECRET`                                                                                                                                                                                                                                                                                                        |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Create a new R2 API token, set both secrets, check that an upload works, then delete the old token                             | None for users                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `GOOGLE_CLIENT_SECRET`                     | In Google Cloud, add a new client secret, set it, test "Continue with Google", then delete the old secret                      | None. Changing `SESSION_SECRET` instead disconnects Gmail sending: reconnect it (step 4 of Google sign-in above).                                                                                                                                                                                                                                                                                                                                                                                           |
| `GITHUB_OAUTH_CLIENT_SECRET`               | In the GitHub OAuth app, generate a new client secret, set it, test "Continue with GitHub", then delete the old one            | None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `RESEND_API_KEY`                           | Create a new key in Resend, set it, send a test alert (`admin -d '{}' $HOST/api/admin/alerts/test`), delete the old key        | None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `PROVISIONING_KEY`                         | Generate one like `SESSION_SECRET`, and set the same value on the server that uses it                                          |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`    | Make and set a new pair; see [push-notifications.md](push-notifications.md)                                                    | Push stops for everyone until they turn it off and on again                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `CF_ANALYTICS_TOKEN`                       | Create a new read-only Account Analytics token, set it, wait for the next hourly check, delete the old token                   | None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `CLOUDFLARE_API_TOKEN` (deploys)           | Create a new token, replace it wherever deploys run, delete the old one                                                        | None                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Rotate immediately if a secret may have leaked. Otherwise, once a year.

## Alerts

Each alert is one email to `ALERT_EMAIL_TO`, sent by the auth object's mailer (Gmail in production,
or Resend), so it counts toward `MAIL_DAILY_LIMIT`. Without a connected Gmail sender (or Resend keys),
alerts are only logged; `/api/admin/safety-nets` shows `"email": false` then.

- The checks run hourly, from one Cron Trigger at minute 7.
- The same alert is sent at most once a UTC day, and at most 10 alerts go out a day. Sign-in
  links share the email quota: Resend's free plan allows 100 a day.
- Sent alerts are listed under `backups/alerts/<date>/` in R2.
- Without `ALERT_EMAIL_TO`, alerts appear only in the Worker logs, as `[alert]`.

**Test:** `admin -d '{}' $HOST/api/admin/alerts/test` returns `{"result":"sent"}`, and the email
arrives. A result of `not_configured` means `ALERT_EMAIL_TO` is missing.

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

### Uploads fail with `storage_full` (507), or "backup skipped" alerts

R2 bills above its free amounts, so the app stops before them (`R2_CEILINGS` in
`apps/edge/src/r2.ts`): uploads stop at 8 GB stored or 500,000 writes in a month; backups stop
at 9.5 GB or 900,000 writes. Writes start counting again on the 1st (UTC). Stored bytes are
recounted from the bucket at 03:00 UTC, so space freed by deletions shows the next morning.

1. In the dashboard, **R2**, the bucket's **Metrics**: see what holds the space (`backups/` or
   workspace files).
2. Free space: check the `backups/` lifecycle rule is active, and delete unneeded files.
3. To raise the ceilings you must accept R2 charges. Ask the owner first; it is a paid service.

### Error spike

1. Dashboard, then **Workers & Pages**, then `incursion-edge`, then **Logs**. Filter to errors
   from the last hour.
2. If a release in the last few hours caused it, roll back (above).
3. Otherwise, fix forward. Add a test that reproduces the error in the same pull request.

### Restore test failed, or nightly export failed

The restore test runs daily at 03:07 UTC on one random workspace. It also checks:

- that the account database was exported in the last 26 hours;
- that exports older than 14 days are gone, which means the lifecycle rule works.

1. Open the result in `backups/restore-tests/<date>.json` in R2:
   `pnpm --filter=edge exec wrangler r2 object get <bucket>/backups/restore-tests/<date>.json --pipe`.
   It names the workspace and each problem.
2. Treat it as urgent: until it is fixed, a real restore may also fail.
3. By problem:
   - **No recent export:** export that workspace now ([backups.md](backups.md#on-cloudflare)) and read the error it returns.
   - **Old exports still exist:** the lifecycle rule is missing. Add it (First-time setup,
     step 2).
   - **Row counts differ:** the export or restore code has a bug. Fix it with a test that
     reproduces it.
4. Rerun the test: `admin -d '{}' $HOST/api/admin/restore-test`.

### Usage check is failing

One or more usage checks could not run, so those limits are not watched. The email lists them.

- `unknown field`: see First-time setup, step 6.
- `responded 403` or `no account`: the token or `CF_ACCOUNT_ID` is wrong. Create a new token
  (Rotate secrets).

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

- **`email_quota_exhausted`:** today's email cap (`MAIL_DAILY_LIMIT`, default 90) is used up. Everything but
  sign-in links and operator alerts stops at three quarters of it, so people can still get in.
  The counter resets at 00:00 UTC.
  1. Check Resend's dashboard for unusual volume, which would suggest abuse.
  2. If the volume is genuine, raise `MAIL_DAILY_LIMIT` in `wrangler.jsonc` and deploy. Stay
     under Resend's 100 a day on the free tier; going above it is a paid plan, so ask the owner.
- **`rate_limited`:** one IP made too many logins, sign-ups or magic-link requests. The limits
  are in `IP_LIMITS` in `apps/edge/src/auth/auth-do.ts` and reset within 15 to 60 minutes.
  Several people behind one office IP can hit them; if that's real use, raise the limit in
  code, with a test.

## Email notification digests

- Ten minutes after someone gets a new in-app notification, each person with unread ones gets one
  email listing them. Kinds they turned off in Settings > Notifications are left out, and so are
  notifications they already read. A failed send is not retried, so nobody gets the same email twice.
- Digests may use at most half of `MAIL_DAILY_LIMIT` a day, so sign-in links always have room. Once
  that half is used, the rest of the day's digests are skipped; in-app notifications still arrive.
- Without email configured (no connected Gmail sender in `gmail` mode, or no Resend keys), digests are
  skipped quietly.
- **People say they get no emails:** check their Settings > Notifications, then the sender's sent mail,
  then whether the day's half of the cap was used up (raise `MAIL_DAILY_LIMIT` as described below).

## Personal API tokens

- People create them in Settings > Personal access tokens. A token (`qq_...`) works like its owner's
  session on the edge API, except it cannot change the password, manage tokens, reveal webhook
  secrets or call the admin routes. Only a SHA-256 hash is stored, so a database export or backup
  holds no usable token.
- **A token leaked:** its owner deletes it in Settings, which takes effect on the next request
  and closes live connections opened with it.
  There is no admin route to delete someone else's token yet; if the owner cannot sign in, add one
  (with a test) before you need it.

## A screen fails

1. In the affected browser, open the developer console and run
   `localStorage.setItem("incursion:edge-debug", "1")`, then reload. Every API call the app makes
   is logged as `[edge] METHOD path body status`.
2. `[edge] not available yet: ...` means no route answers that call: a screen asks for something
   `apps/web/core/edge` does not have.
3. A `4xx` with a `code` (for example `project_admin_required`) is the server refusing the
   change under the permission rules; the change has been undone in the browser.
4. Data looks stale or wrong in one browser only: sign out and back in. Signing out deletes
   that browser's copy, and signing in loads a fresh one. Unsent offline edits in that browser are
   lost, so do this only after it has been online.
5. Turn logging off with `localStorage.removeItem("incursion:edge-debug")`.

## Incursion Pro

Paid features: customer requests, single sign-on, SCIM, the audit log, SLAs, IP limits, required
two-factor sign-in, approval steps, workspace roles and copying access rules to other workspaces. Their screens
and checks are in this repository. What a plan includes, licenses, card payments and the saved access rules are in a
separate service, in the private incursion-agent repository (`customers/`), which this server reaches through
service bindings (`CUSTOMERS` and `PRO`). A self-hosted copy has no such service, so there these features are off.

1. Deploy the service (its README) and apply its database migrations.
2. Add both bindings to the environment in `apps/edge/wrangler.jsonc`, as `preview` has them, and deploy. A
   deploy fails while the service does not exist, so do this second.
3. A workspace admin opens **Workspace settings > Plan** and pastes a license key, or buys a plan by card
   when card payments are set up in the service. The page says which plan includes what; the service decides it.

A plan bought by card is paid for each member and admin; guests are free. The daily housekeeping of each workspace
tells the service how many there are, so someone who joins or leaves changes the next bill within a day.

When a plan ends, nothing is deleted, but **the rules stop applying**: required single sign-on, IP limits and
required two-factor at once (so an unpaid bill locks nobody out), SLAs, approval steps and workspace roles within a
day. They work again with a new plan. An admin can remove saved settings without a plan.

- **Proving a domain.** Single sign-on and SCIM act only for approved domains whose DNS has the TXT record that
  **Security** shows (`_incursion.<domain>`). Approving a domain takes only an address there, which any employee has.
- **Single sign-on** is OpenID Connect; there is no SAML. The workspace owner can always use a password.
- **Access rules** (IP ranges, two-factor) are checked on every request for the workspace, in the app, the API and
  MCP. If the service does not answer, a workspace that has rules is closed until it does. A live connection that is
  already open is not cut when the rules change. They do not apply to the directory's SCIM token.
- **Approval steps** (Project settings > States): only approvers and admins can move work into the state. Anyone
  else's move is refused and the approvers are notified, once a day per person and state. Automations are not held.
- **Audit log:** 30 days of changes, and a year of security events.
- **Locked out by an access rule:** delete the workspace's row in the service's `policies` table.

The AI agent that runs on a person's own key is not a Pro feature: see [ai-agent.md](ai-agent.md).

## Customer requests (Incursion Pro)

Which customers asked for a work item: a **Customers** row on each work item and a **Customers** page in
the sidebar. The screens are in this repository; the customers, their requests and the license
check are in a separate service, `incursion-customers` in the private incursion-agent repository. This
server reaches it through a service binding, which works only between Workers on the same Cloudflare
account, so a self-hosted copy has no customer requests. Without the binding the page and the row do not
show.

Set up: [Incursion Pro](#incursion-pro).

Admins do everything. Members add and rename customers, and add and remove requests on the work items they
can see; guests see nothing of it. Lists and counts leave out work items the reader cannot see.

## Published projects (public pages)

Project admins publish a project from its menu (Publish). The public page is
`<origin>/spaces/issues/<anchor>`: read-only titles, states, priorities, labels and dates, with no
comments or people. Each work item has its own page, `<anchor>/<KEY-12>`, which adds its
description as plain text. Anyone with the link can open them.

- Unpublishing takes it down at once. Pages are cached for a minute; unpublishing clears the
  cache in the data centre that served the request, so a far-away visitor may see it for up to a
  minute longer.
- Archiving the project hides the page too.
- In the Publish dialog, admins can also:
  - **List on Discover:** `<origin>/spaces/discover` (also under Help) lists these projects with
    their description, likes and activity; it is refreshed on each publish change and daily.
  - **Show a contact form:** visitors' messages are emailed to the project's admins, whose
    addresses stay hidden. At most 5 an hour per network, within `MAIL_DAILY_LIMIT`. The sender's
    address is typed by them and not checked.
  - **Looking for people:** a note shown on the page and on Discover.
- Signed-in people can like a public project (one like each); visitors who are not signed in are
  sent to sign in first.
- Instance admins put a listed project at the top of Discover:
  `admin -d '{"featured":true}' "$HOST/api/admin/discover/<anchor>"` (`false` undoes it).

## Workspace ownership

The owner hands a workspace to another workspace admin under **Settings > General > Ownership**.
The new owner accepts from the emailed link within 7 days; until then the owner can cancel. The
old owner stays an admin.

## Planning, rollover and offline

- **Initiatives** (sidebar > More > Initiatives): goals above modules from any project, with a status,
  target date and progress (completed of not-cancelled work). Kept by the workspace object, not synced.
  Members and admins edit; the creator or an admin deletes. The **Roadmap** view draws dated modules
  on a timeline. People see only modules of projects they are in.
- Initiatives also take **health updates** (on track, at risk, off track, with a note; newest shown)
  and **milestones** (dated, ticked off when reached; diamonds on the roadmap).
- **Project settings > Templates** (members): ready-made work items; "New work item" opens the create
  form filled in. Kept by the workspace object, not synced.
- **Workspace settings > Labels** (admins): label names across projects; "Add to all projects" creates
  the label where a project lacks one of that name (any case).
- **Workspace settings > Integrations**: where each integration is set up.
- **Link previews**: a Figma, Loom or YouTube link alone on its line, or in a work item's links, has a preview
  under it. It loads from that service only when someone opens it.
- **Keyboard**: J/K move through work items on screen, Enter opens one, X selects it; S, P, A, I and L
  act on the open peek or the row last pointed at.
- **Insights** (sidebar > More > Insights): completed per week, cycle time (started to done) and lead
  time (created to done) as median and 85th percentile over 90 days, open work by state, priority and
  assignee, stale work (open, untouched 30+ days) and cycle velocity. Computed on request from the
  workspace object for projects the person is in; CSV of completed work.
- **Inbound webhook** (project settings, admins): a secret address that turns any JSON POST into a
  work item, in Intake when the project uses it. Settings > Integrations gives Zapier, Make, n8n, Sentry,
  PagerDuty and Datadog an address each, with the steps to set them up. Up to 60 an hour per address.
  Sentry's own messages (issues, alerts and its older webhooks plugin) and PagerDuty's are read too; news that
  an issue or incident was resolved or assigned makes nothing. Making a new address stops the old one. With a domain for it, the project also gets an
  email address: see "Email to work item" below.
- **Webhooks** (Settings > Webhooks): a delivery that gets no 2xx answer is sent again after 1, 5 and
  30 minutes, 2 hours and 12 hours, then given up. Settings show the last failure until a delivery arrives.
- **Chat notifications**: the Slack webhook setting also takes Discord webhook addresses and
  Microsoft Teams ones from its Workflows app. **Pull requests**: opening one that names a work item moves it to
  the project's first started state; merging moves it to done.
- **Cycle rollover**: each day, work that is not completed or cancelled in a cycle that has ended
  moves to the project's next cycle. With no next cycle, nothing moves until one exists.
- **Offline**: `public/sw.js` keeps the app shell and build files; account reads fall back to their
  last reply. To switch it off, deploy a `sw.js` that calls `self.registration.unregister()`.

## Email to work item

Mail sent to a project's secret address becomes a work item: the subject is the title, the text is the
description, and its first line names the sender. It is the inbound webhook in another form: the same
token, the same 60 an hour, made as the admin who created the address, in Intake when the project uses it.

It is off, and the settings show no email address, until you do this once. You need a domain whose DNS is
on Cloudflare, in the account that runs the Worker; a `workers.dev` address cannot receive email. Email
Routing takes over the domain's MX records, so do not use a domain whose mailboxes are with another
provider (Google Workspace, for example): Cloudflare refuses it with error 2008. Use a separate domain.

1. Cloudflare dashboard, **Compute > Email Service > Email Routing > Onboard Domain**: choose the domain.
   Skip this if it already uses Email Routing; its other addresses keep working.
2. **Settings** of that domain there: turn on **Subaddressing**. Every project's address starts with `in+`,
   and this sends them all to one rule.
3. Deploy the Worker with this version (see "Deploy"), so that it can be chosen in the next step.
4. **Routing Rules > Create routing rule**: pattern `in`, action **Send to a Worker**, Worker
   `incursion-edge` (`incursion-edge-preview` for preview). No catch-all rule is needed.
5. Add `"INBOUND_EMAIL_DOMAIN": "example.com"` (your domain) to that environment's `vars` in
   `apps/edge/wrangler.jsonc`, and deploy again.
6. In a project's settings, press **Create address** (or **Replace address**, which stops the old one), and
   send an email to the address shown. If no item appears, look at the Email Routing activity log and the
   Worker's logs.

How it treats mail:

- **The sender is not checked.** Anyone can write any From address, so it is shown and grants nothing. Who
  knows the address can create items: if it leaks, replace it.
- **HTML** is reduced to its words. **Attachments** are left out.
- **Over 1 MB**, a wrong address, or more than 60 an hour: refused, and the sender gets a bounce saying why.
- **Out-of-office replies, bounces and other automatic mail** (`Auto-Submitted`, `Precedence: bulk`) are
  dropped without an answer. Tools that send such mail should post to the web address instead.
- **Replies** to an email become new items; they are not added to the first one as comments.
- On the Workers Free plan a large email can run out of CPU time (`EXCEEDED_CPU` in the logs) and be lost.

**Test locally:** put `INBOUND_EMAIL_DOMAIN=example.com` in `apps/edge/.dev.vars`, start the app, create an
address, save an email with its headers (`Message-ID` is required) as `mail.eml`, then:

```sh
curl 'http://127.0.0.1:8787/cdn-cgi/local/email' --url-query 'from=ann@example.com' \
  --url-query 'to=<the address>' --data-binary @mail.eml
```

## Approved email domains and sessions

- **Workspace settings > Security** (admins): approved email domains. Someone whose address is at one
  can join from **Workspace invites** as a member, without an invitation, but only in a session that
  proved the address (signed in with an email link or Google; a password alone does not). Public
  providers such as gmail.com are refused. Up to 10 domains. An admin can add only the domain of their
  own address, in a session that proved it the same way; domains already there can be kept or removed
  by any admin.
- **Profile > Security > Active sessions**: each person sees where they are signed in (browser and
  method) and can sign out one session or all others. Its live connections (board updates, open docs)
  are closed right away. Servers cache sessions for up to 30 seconds, so its other requests can keep
  working that long.

- **Password sign-up does not check the address**, so someone could register another person's. The
  first time an address is proved (email link, Google, GitHub or GitLab) on an account that was made
  with a password, the password is removed, every other session is signed out and its API tokens are
  deleted. The person sets a password again in Profile > Security; that one stays.

## Two-factor sign-in

- **Profile > Security > Two-factor sign-in**: each person can turn on a code from an authenticator
  app. Signing in with a password or an email link then asks for it. They get 10 recovery codes,
  shown once; each works once instead of a code. Turning it off takes a code or a recovery code.
- **Google, GitHub and GitLab sign-ins do not ask for it.** They rely on the second step of that
  account.
- **API tokens keep working** without a code. Only a signed-in browser session can turn it on or off.
- **The address must be proved first** (see the password note above). Otherwise a stranger who
  registered someone's address could lock its owner out.
- **Limit**: 10 wrong codes lock code entry for that person for 15 minutes.

**Someone lost their phone and their recovery codes.** Check who they are some other way first, not
by an email they send you: the code is what protects them if their inbox is taken over. Then, as an
instance admin ("Admin calls" above):

```bash
admin -d '{"email":"<their email>"}' $HOST/api/admin/two-factor/reset
```

This only turns two-factor off. They still need their password or an email link to sign in, and can
set it up again. `404 two_factor_not_on` means it was not on. An admin cannot use this on their own
account (`400 own_account`). If the only admin is locked out, add a second person's address to
`INSTANCE_ADMIN_EMAILS`, deploy, and have them run it.

## SCIM

- **SCIM 2.0** (Security > User provisioning): makes a bearer token (shown once, only its hash kept)
  and the base URL `/api/scim/v2/<workspace id>`. The directory can create, list, filter
  (`userName eq`), read, activate and deactivate users. Deactivating removes the person from the
  workspace and ends all of their sessions; it can add only addresses at a proved domain; the last admin cannot be removed. Groups are not supported.

## Emailed project exports

Project admins use **Project settings > General > Email me a full export**: every row of the
project (work items, comments, pages, cycles, history), in the backup format, as a link emailed to
them. One per project every ten minutes.

- Files are stored under `exports/<workspace-id>/` in R2 and counted against the backup budget.
  Uploaded files are listed, not copied.
- The link stops working after 7 days, and the daily housekeeping deletes older exports. Anyone
  with the link can download it until then.

## Deleting an account

Settings > Deactivate account deletes the person's account, sessions, tokens, images and own
data, and takes them out of every workspace. It is refused while they are the only admin of a
workspace (the message names it): make someone else an admin there, or delete that workspace,
first.

## Feedback from users

- Everyone has **Help > Send feedback** (also Ctrl+K > "Report bug"). Each message is kept in the auth
  object and emailed to every instance admin (best effort, within `MAIL_DAILY_LIMIT`). A person can send
  at most 20 a day.
- Instance admins read them under **Help > Feedback from users**, or download them:
  `curl -H "authorization: Bearer $TOKEN" "$HOST/api/admin/feedback?format=csv" -o feedback.csv`.
- Deleting an account deletes the feedback it sent.
