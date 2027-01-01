# Backups and restore

Incursion has two kinds of backup:

| Kind                          | Made by                                                       | Where                                                | Restored with            |
| ----------------------------- | ------------------------------------------------------------- | ---------------------------------------------------- | ------------------------ |
| **Database export** (JSON)    | The Worker: each Durable Object exports its own SQLite daily. | The `FILES` bucket, under `backups/`                 | An admin API call        |
| **Volume archive** (`tar.gz`) | Self-hosted only: the `backup` container.                     | `/opt/incursion/backups` (Docker), `/backups` (Helm) | `incursion restore FILE` |

On Cloudflare only the exports exist. A self-hosted install has both: the same Worker code makes
the exports (into its file store on the data volume), and the archive holds the whole volume,
exports included.

Both contain password hashes, and a volume archive also holds the instance's secrets. Never make
the bucket public, and copy backups only to storage as private as the server.

- [The export format](#the-export-format)
- [How backups happen](#how-backups-happen): [Cloudflare](#on-cloudflare), [self-hosted](#self-hosted-docker-and-helm)
- [Restore a workspace](#restore-a-workspace), [the account database](#restore-the-account-database),
  [a self-hosted install](#restore-a-self-hosted-install)
- [What was run to check this page](#what-was-run-to-check-this-page)

## The export format

Code: [`apps/edge/src/ops/backup.ts`](../apps/edge/src/ops/backup.ts).

### Files

Each export is one gzipped JSON file. The keys in the bucket:

| Key                                                      | In backup.ts         | What                                                                                |
| -------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------- |
| `backups/workspaces/<workspace-id>/<YYYY-MM-DD>.json.gz` | `workspaceBackupKey` | One workspace's database. The UTC day; a second export that day replaces the first. |
| `backups/auth/<YYYY-MM-DD>.json.gz`                      | `authBackupKey`      | The account database (one for the whole instance).                                  |
| `exports/<workspace-id>/<token>.json.gz`                 | `exportKey`          | A project export a project admin asked for (see below). Not restorable.             |
| `backups/restore-tests/<YYYY-MM-DD>.json`                |                      | The daily restore test's result (plain JSON, not an export).                        |

Objects are stored with `content-type: application/json`, `content-encoding: gzip`, and two
custom metadata fields: `schemaVersion` and `rows` (the row counts, as JSON).

To read one, download it and unzip it:

```sh
pnpm --filter=edge exec wrangler r2 object get <bucket>/backups/auth/<YYYY-MM-DD>.json.gz --file auth.json.gz
gunzip -c auth.json.gz | jq .counts
```

Add `--local --env preview` to read from a `wrangler dev` instance instead of Cloudflare.

### Shape

```jsonc
{
  "format": 1, // BACKUP_FORMAT; anything else is refused
  "kind": "workspace", // "workspace", "auth" or "project"
  "id": "73a991a2-3be6-41f3-a87b-ddd05a63babf", // workspace id; "global" for auth; project id for a project export
  "schemaVersion": 53, // the database's migration number when exported
  "exportedAt": "2026-12-09T04:37:09.749Z",
  "counts": { "states": 10, "work_items": 14 /* ... one entry per table */ },
  "tables": {
    "states": {
      "columns": [
        "id",
        "project_id",
        "name",
        "color",
        "state_group",
        "sort_order",
        "is_default",
        "created_by",
        "created_at",
        "updated_at",
        "is_triage",
      ],
      "rows": [
        [
          "ea626a4e-…",
          "77dcf958-…",
          "Backlog",
          "#a3a3a3",
          "backlog",
          65535,
          1,
          "f5d15dee-…",
          1796790958,
          1796790958,
          0,
        ],
      ],
    },
    /* ... every other table */
  },
}
```

- `tables.<name>.rows` are arrays in the order of `columns`, exactly as SQLite stores them:
  numbers, strings or `null`. A blob is written as `{"$b64": "<base64>"}`.
- Times are Unix seconds, as in the database.
- `counts` is the number of rows per table. A restore returns the counts it ended with, so the
  two can be compared.

### What is in it

Every table of the Durable Object's SQLite database, except:

- `_meta`: the schema version and small operational values (last export day, operation numbers
  a restore rolled back, project export throttling). A restore keeps the target's own `_meta`.
- SQLite's own tables (`sqlite_*`, including `sqlite_sequence`) and the runtime's (`_cf_*`, `__*`).

The **workspace** export holds everything in the workspace: the `workspace` row, `members` and
`project_members`, `projects`, `states`, `labels`, `work_items` and everything attached to them
(comments, activities, links, relations, subscriptions, attachment records, reactions,
checklists, templates, recurring items), cycles, modules, pages and their versions, views,
boards, intake, goals, initiatives, ideas and votes, estimates, time and costs, budgets,
automation rules and runs, the agile tables, webhooks and inbound hooks, integration secrets
(encrypted), notifications and favourites, security events, and `oplog`, the log of changes the
browsers sync from. The tables come from the code, so the list grows with migrations; the
`counts` of any export lists them all.

The **account** export (`backups/auth/…`) holds `users` (with password hashes), `sessions`,
`workspaces` (the registry of slugs and ids), `workspace_members` (the index of who is in which
workspace), `workspace_domains`, invitations, magic links, API and SCIM token hashes, two-factor keys
(encrypted) and recovery code hashes, SSO connections, email preferences, the outbox, feedback, rate
limits and login failures, public directory data, and `r2_usage`.

### What is not in it

- **Uploaded files.** Attachments, images in pages and profile pictures live in the bucket, not
  in the database. The export has their records, not their bytes.
  On Cloudflare nothing else copies them; self-hosted, the volume archive includes them.
- **Secrets.** `SESSION_SECRET` and the RSA keys are Worker secrets on Cloudflare and are not in
  any export. Some stored values (for example Slack webhook URLs, see
  [`schema.ts`](../apps/edge/src/workspace/schema.ts)) are encrypted with a key derived from
  `SESSION_SECRET`: restored into an instance with a different secret, they cannot be read.
- `_meta` and SQLite's own tables, as above.

### Older and newer exports

- An export from **older** code restores into newer code: rows go in by column name, columns
  added since take their defaults, tables added since stay empty, and columns that no longer
  exist are skipped. `apps/edge/test/safety-nets.test.ts` has a test for this.
- An export from **newer** code is refused with `409 backup_newer_than_code`.

### Project exports

**Project settings > General > Email me a full export** writes the same format with
`"kind": "project"` and only that project's rows, to `exports/<workspace-id>/<token>.json.gz`.
It leaves out `oplog`, notifications, favourites and integration secrets. It is for people to
take their data with them; there is no call that restores one. Details are in
[operations.md](operations.md#emailed-project-exports).

## How backups happen

### On Cloudflare

**Nightly exports.** No Cron Trigger is involved: each workspace's Durable Object exports itself
when its daily housekeeping alarm runs, and the account database does the same. Each exports at
most once per UTC day (`last_backup_day` in `_meta`).

- Before writing, the export asks the account database for room in the bucket
  (`reserveR2Write`). Near the free-plan limit it is refused and an alert says "backup skipped".
- A failed export sends a "Nightly export failed" alert and is tried again the next day.
- Exports are deleted after 14 days by the bucket's lifecycle rule on `backups/`. The rule is
  part of [first-time setup](operations.md#first-time-setup-each-environment); without it,
  exports pile up.
- Deleting a workspace writes one last export first; if it cannot be written, nothing is
  deleted.

**Export now**, for example before a risky change, with the `admin` helper from
[operations.md, Admin calls](operations.md#admin-calls):

```sh
admin -d '{}' $HOST/api/admin/workspaces/<slug>/backup   # one workspace
admin -d '{}' $HOST/api/admin/auth/backup                # the account database
```

Each answers the key, the size in bytes and the row counts:

```json
{ "key": "backups/auth/2026-12-09.json.gz", "bytes": 1501, "counts": { "users": 3, "sessions": 4, "workspaces": 1 } }
```

**The daily restore test.** One Cron Trigger runs at minute 7 of every hour
([`scheduled.ts`](../apps/edge/src/ops/scheduled.ts)). At 03:07 UTC it also runs the restore
test ([`restore-test.ts`](../apps/edge/src/ops/restore-test.ts)):

1. It checks that the account database was exported in the last 26 hours.
2. It picks one workspace at random and checks that it was exported in the last 26 hours, and
   that none of its exports is older than 15 days (which would mean the lifecycle rule is missing).
3. It restores the newest export into a new, empty Durable Object, compares the row counts with
   the export's, and deletes that object.
4. It writes the result to `backups/restore-tests/<YYYY-MM-DD>.json` and sends an alert if
   anything was wrong.

Run it now with `admin -d '{}' $HOST/api/admin/restore-test`. A passing result:

```json
{
  "day": "2026-12-09",
  "ok": true,
  "problems": [],
  "workspace": { "id": "73a991a2-3be6-41f3-a87b-ddd05a63babf", "slug": "demo" },
  "backupKey": "backups/workspaces/73a991a2-3be6-41f3-a87b-ddd05a63babf/2026-12-09.json.gz",
  "mismatches": [],
  "rows": 193
}
```

What to do when it fails is in
[operations.md, Restore test failed](operations.md#restore-test-failed-or-nightly-export-failed).

### Self-hosted (Docker and Helm)

**Volume archives.** The `backup` container runs the same image with `backup-loop`
([`incursion-entrypoint`](../apps/edge/selfhost/bin/incursion-entrypoint)). Every hour it looks
at the newest archive; if it is older than `BACKUP_EVERY_HOURS` (24), it makes a new one. So a
backup also follows soon after the server was down.

Each archive is `incursion-<YYYYMMDD-HHMMSS>.tar.gz` (UTC) of everything in `/data`:

- every SQLite database (the account database, one per workspace, and the file store holding
  uploads and exports), copied with SQLite's online backup, so it is consistent while people
  work, then checked with `PRAGMA quick_check`; a database that fails the check stops the backup;
- every other file, notably `secrets/session_secret`, `secrets/rsa_signing_key` and
  `secrets/rsa_sealing_key`;
- not the `-wal` and `-shm` files (the online backup already includes their contents).

Inside, each Durable Object class has a folder of SQLite files named by object id:

```text
./incursion-auth/<id>.sqlite         the account database
./incursion-workspace/<id>.sqlite    one per workspace
./incursion-files/<id>.sqlite        the file store: uploads and the database exports
./incursion-cron/<id>.sqlite         the hourly schedule
./<class>/metadata.sqlite            workerd's own index of the objects
./secrets/session_secret, rsa_signing_key, rsa_sealing_key
```

The newest `BACKUP_KEEP` (7) archives are kept. A failed backup is logged and tried again an
hour later; `incursion doctor` warns when the newest archive is more than 36 hours old. What a
crash or power cut leaves of a backup is deleted when the `backup` container starts again.

```sh
incursion backup     # one archive now (Docker)
```

On Helm, `kubectl exec incursion-0 -c backup -- incursion-entrypoint backup` (from
[self-hosting.md](self-hosting.md#kubernetes); not run for this page).

`incursion upgrade` makes an archive before it changes anything.

Archives on the server's own disk do not survive losing the server. Copy them elsewhere, for
example with a nightly `rclone copy /opt/incursion/backups remote:incursion` from cron (an
example; not run for this page).

**Database exports.** The Worker's nightly exports and the 03:07 restore test run self-hosted
too, into the file store on the volume, and the admin calls below work the same way (the
workspace export, list and restore were run on the Docker image). The file store has no
lifecycle rule, so the hourly job does its work: each run deletes everything under `backups/`
uploaded more than 14 days ago, as the rule does on Cloudflare (`CronDO` in
[`selfhost/entry.ts`](../apps/edge/selfhost/entry.ts), tested in `selfhost/files.test.ts`). The
archives above are separate and follow `BACKUP_KEEP`.

## Restore a workspace

Puts one workspace back to a day's export. The same calls work on Cloudflare and self-hosted.
Set up `HOST`, `TOKEN` and the `admin` helper first, as in
[operations.md, Admin calls](operations.md#admin-calls); you must be an instance admin.

1. List the exports, newest first, and pick a date:

   ```sh
   admin $HOST/api/admin/workspaces/<slug>/backups
   ```

   ```json
   {
     "workspaceId": "73a991a2-…",
     "backups": [{ "date": "2026-12-09", "bytes": 15203, "uploaded": "2026-12-09T04:37:10.166Z" }]
   }
   ```

2. Optional: keep today's state first with `admin -d '{}' $HOST/api/admin/workspaces/<slug>/backup`.
   This replaces today's export, so do not do it when the export you want to restore is today's.
3. Restore:

   ```sh
   admin -d '{"date":"YYYY-MM-DD"}' $HOST/api/admin/workspaces/<slug>/restore
   ```

   - All of the workspace's tables are replaced with the export's rows in one transaction:
     either all of it is restored or nothing changes.
   - Every connected browser reloads its copy. Browsers that saw changes made after the export
     reload when they next connect. Edits a browser made offline are still sent, and checked
     against the restored data as usual.
   - Uploaded files are not touched. Files deleted since the export do not come back. Attachments
     uploaded since lose their record, and the daily housekeeping deletes them from the bucket.

4. The answer has the key, `expected` (the export's counts) and `actual` (the counts after the
   restore). They must be equal:

   ```json
   {
     "key": "backups/workspaces/73a991a2-…/2026-12-09.json.gz",
     "expected": { "work_items": 14, "oplog": 95 /* ... */ },
     "actual": { "work_items": 14, "oplog": 95 /* ... */ },
     "schemaVersion": 53
   }
   ```

Errors:

| Answer                                | Meaning                                                      |
| ------------------------------------- | ------------------------------------------------------------ |
| `400 date_required`                   | The body needs `{"date":"YYYY-MM-DD"}`.                      |
| `404 backup_not_found`                | No export of this workspace on that day. List them (step 1). |
| `400 not_a_workspace_backup`          | The file at that key is not a workspace export.              |
| `409 backup_newer_than_code`          | The export is from newer code. Deploy that version first.    |
| `409 backup_is_for_another_workspace` | The export's workspace id is not this workspace's.           |
| `401` / `403`                         | Not signed in, or not an instance admin.                     |

**A workspace deleted by mistake** cannot be restored this way: the call needs the workspace to
exist. Its last export stays in `backups/workspaces/<workspace-id>/` for 14 days (on Cloudflare),
but bringing it back is manual engineering work, and its uploaded files are gone. Self-hosted,
restoring a volume archive from before the delete brings everything back, but also rolls back
every other workspace.

## Restore the account database

Do this only if the account database itself is damaged.

```sh
admin -d '{"date":"YYYY-MM-DD"}' $HOST/api/admin/auth/restore
```

- Users, the workspace registry and the membership index go back to that day. Accounts created
  since are gone; their owners sign up again and are added back to their workspaces.
- Every session is ended, so everyone signs in again, you included. A token can keep working for
  up to 30 seconds (the Worker's session cache).
- The answer has `expected` and `actual` counts like a workspace restore. Both show the
  export's `sessions` count, because the counts are taken before the sessions are deleted.
- Errors: `400 date_required`, `404 backup_not_found`, `400 not_an_auth_backup` and
  `409 backup_newer_than_code`, as above.

## Restore a self-hosted install

This replaces **everything** (every workspace, all accounts, uploaded files and the secrets)
with an archive. To roll back a single workspace, use [the API restore](#restore-a-workspace)
instead.

### Docker

```sh
incursion restore incursion-20261209-043000.tar.gz
```

The name is looked up in `/opt/incursion/backups`; a path elsewhere is copied there first.

1. It asks you to type `restore`.
2. It stops `app` and `backup`.
3. It runs the image's `restore` command, which refuses if the app still answers, checks that
   the archive can be read, saves the current data to
   `backups/before-restore-<YYYYMMDD-HHMMSS>.tar.gz`, empties `/data`, and unpacks the archive.
4. It starts everything and waits up to 3 minutes for the app to be healthy.

If the result is wrong, restore the `before-restore-…` archive the same way. The newest
`BACKUP_KEEP` (7) of these are kept too; copy one elsewhere to keep it for good.

The same steps without the prompt, for scripts, run in `/opt/incursion`:

```sh
docker compose stop app backup
docker compose run --rm --no-deps app restore incursion-20261209-043000.tar.gz
incursion start
```

### Helm

Not run against a cluster. The image's command is the same: scale the StatefulSet to zero, run a
pod with the data volume at `/data` and the backup volume at `/backups` that runs
`incursion-entrypoint restore <file>`, then scale back to one.

## What was run to check this page

On 2026-12-09, from this branch:

- **Admin calls:** every `admin` call on this page (both exports, the list, both restores, the
  restore test and the `date_required` and `backup_not_found` errors) against a local
  `wrangler dev` (`PORT=8791 node apps/edge/dev-local.mjs --no-build`) seeded with
  `node apps/edge/seed-local.mjs`. The outputs shown are from that run. After the account
  restore, the old token answered `200` at once and `401` 35 seconds later. `jq` was not
  installed; a stand-in that only does `.`, `-c` and `-r .field` was used.
- **Reading an export:** `wrangler r2 object get … --local --env preview --file …` and
  `gunzip -c … | jq .counts` on the exports made above. Not run against a Cloudflare bucket.
- **Edge test pool:** `npx vitest run test/safety-nets.test.ts` in `apps/edge`, 18 tests passed
  (exports, restores, older exports, the restore test).
- **Docker:** the image built with
  `docker build -f apps/edge/selfhost/Dockerfile -t incursion:backups-doc .`, then
  `deploy/docker/smoke.sh incursion:backups-doc` passed (start, sign-up, `incursion backup`,
  restart, the scripted restore, `incursion doctor`). It ran in WSL (Ubuntu) against Docker
  Desktop on Windows.
- **`incursion restore FILE` itself:** smoke.sh skips the prompt, so a second throwaway stack ran
  it under `script` (for a terminal), typing `restore`: a workspace made after the archive was
  gone afterwards (`404`), the one before it was back (`200`), sign-in worked, and a
  `before-restore-…` archive was written. Typing anything else cancelled it. The archive listing
  above is from that run.
- **Admin calls on Docker:** the workspace export, list and restore calls, on the same stack.
- **Not run:** anything on Helm; the nightly alarms and the 03:07 trigger themselves (the
  restore test was started by its admin call); `backup_newer_than_code` and the
  `not_a_…_backup` errors (read from the code; no test covers them); the workspace-id check
  outside the test pool; the `rclone` example; anything against a production instance.
