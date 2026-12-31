# Self-hosting Incursion

Incursion runs on Cloudflare (Workers, Durable Objects, R2). The self-hosted build runs the same
Worker on **workerd**, Cloudflare's open-source Workers runtime, in one container. There is no
database server to run: each workspace is a SQLite database on one volume.

Two ways to run it:

- **[Docker](#docker): one Linux server.** One command installs Docker, HTTPS (Caddy and
  Let's Encrypt), daily backups and an `incursion` command for upgrades, restores and checks.
- **[Kubernetes](#kubernetes): a Helm chart** for clusters you already run.

The image is `ghcr.io/champion19007/incursion`, for amd64 and arm64.

## What you need

- A Linux server with 1 vCPU and 1 GB of memory (enough for a team of dozens), and disk for
  your data plus a week of backups.
- A domain name pointing at the server (an A or AAAA record), with ports 80 and 443 open.
  Without one, it runs on plain HTTP at the server's address.
- For email (sign-in links, invitations, digests): a [Resend](https://resend.com) API key.
  Without it, emails are written to the log instead.

## Docker

```sh
curl -fsSL https://raw.githubusercontent.com/champion19007/incursion/main/deploy/docker/install.sh | sudo bash
```

It asks for the domain and the admin's email, writes `/opt/incursion/.env`, and starts three
containers:

| Container | What it does                                                                      |
| --------- | --------------------------------------------------------------------------------- |
| `app`     | Incursion. Restarted if it crashes, stops answering, or the server reboots.       |
| `backup`  | Backs up the data to `/opt/incursion/backups` every 24 hours.                     |
| `proxy`   | Caddy: gets and renews the HTTPS certificate, and holds requests during restarts. |

Open the address and sign up with the admin email. Sign-up is closed to everyone else; invite
people from workspace settings, or set `ALLOW_SIGNUP=1`.

### The `incursion` command

| Command                       | What it does                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| `incursion status`            | What is running, the version, the last backup and free disk.                                        |
| `incursion doctor`            | Checks Docker, health, DNS, the certificate, disk, backups, email.                                  |
| `incursion logs [service]`    | Follows the log of `app` (default), `backup` or `proxy`.                                            |
| `incursion restart`           | Applies changes made to `.env`.                                                                     |
| `incursion upgrade [VERSION]` | Backs up, moves to the latest (or given) version, and rolls back if the new version does not start. |
| `incursion backup`            | Makes a backup now.                                                                                 |
| `incursion restore FILE`      | Replaces all data with a backup (asks first; saves the current data).                               |
| `incursion start` / `stop`    | Starts or stops everything.                                                                         |

### Settings

All settings are in `/opt/incursion/.env`, described in
[deploy/docker/.env.example](../deploy/docker/.env.example). Change one, then run
`incursion restart`. The ones most people change:

- `APP_ORIGIN`: the address, exactly as typed in the browser.
- `INSTANCE_ADMIN_EMAILS`: who administers the instance (may sign up while sign-up is closed).
- `MAIL_MODE=resend` and `RESEND_API_KEY`: turn on email.
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: turn on push notifications; see
  [push-notifications.md](push-notifications.md) for how to make them.
- Google, GitHub or GitLab sign-in: the `*_CLIENT_ID` and `*_CLIENT_SECRET` pairs.
  Their callback URLs are `APP_ORIGIN` + `/api/auth/google/callback`, `/api/auth/github/callback`
  and `/api/auth/gitlab/callback`.
- Slack and Discord channels connected with one approval, instead of a pasted address: the
  `SLACK_CLIENT_*` and `DISCORD_CLIENT_*` pairs, with the callback URLs `APP_ORIGIN` +
  `/api/connect/slack/callback` and `/api/connect/discord/callback`.

`SESSION_SECRET` and the two RSA keys are created on first start and kept in the data volume
(`/data/secrets`), so they are in every backup. Keep backups private.

### Behind your own proxy

If nginx, Traefik or a load balancer already handles HTTPS, set `SITE_ADDRESS=:80` and
`HTTP_PORT` to a free port, and proxy to it. Pass the client address in `X-Real-IP` (sign-in
rate limits use it), allow request bodies of 100 MB for uploads, and allow WebSockets on
`/collaboration`.

## Kubernetes

```sh
helm install incursion ./deploy/helm/incursion \
  --set appOrigin=https://pm.example.com \
  --set config.INSTANCE_ADMIN_EMAILS=you@example.com \
  --set ingress.enabled=true --set ingress.host=pm.example.com \
  --set ingress.annotations."cert-manager\.io/cluster-issuer"=letsencrypt
```

The chart runs one pod (a StatefulSet) with the app and the backup loop, a 10 GB data volume and
a 10 GB backup volume, health probes, and an optional Ingress (ingress-nginx settings for uploads
and WebSockets are included). Settings go in `config` and secret settings in `secrets` or a
Secret you name in `existingSecret`; see [values.yaml](../deploy/helm/incursion/values.yaml).

It always runs **one** replica: the databases are files on the volume, so two copies cannot run
at once. The volumes are kept when the release is uninstalled.

```sh
kubectl logs incursion-0 -c app -f                                   # logs
kubectl exec incursion-0 -c backup -- incursion-entrypoint backup    # backup now
kubectl cp incursion-0:/backups/<file> ./<file> -c backup            # copy a backup out
helm upgrade incursion ./deploy/helm/incursion --reuse-values --set image.tag=<version>
```

To restore, see [backups.md](backups.md#helm).

## Backups

The `backup` container writes a `.tar.gz` of the data volume (databases, uploaded files and
secrets) every 24 hours and keeps the newest 7. Copy them off the server. What is in an archive,
how to restore one, and how to roll back a single workspace instead are in
[backups.md](backups.md).

## Troubleshooting

Run `incursion doctor` first; each problem it finds says what to do.

| Symptom                                        | Likely cause and fix                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| The browser cannot connect                     | DNS does not point at the server yet, or ports 80/443 are closed in a firewall or cloud security group. `incursion doctor` checks both.     |
| Certificate warning, or "no certificate yet"   | Let's Encrypt could not reach the server on port 80. Fix DNS or the firewall; Caddy retries by itself. `incursion logs proxy` shows why.    |
| "The app did not become healthy"               | `incursion logs app`. `APP_ORIGIN is not set` means `.env` is missing it.                                                                   |
| Sign-in links or invitations never arrive      | `MAIL_MODE` is `console`: links are in `incursion logs`. With Resend, check the key and that `MAIL_FROM` is on a domain verified in Resend. |
| "Sign-up is disabled"                          | Expected for addresses not invited. Add the address to `INSTANCE_ADMIN_EMAILS`, invite it, or set `ALLOW_SIGNUP=1`.                         |
| Too many sign-in attempts refused for everyone | Your proxy is not passing `X-Real-IP`, so all users share one address. See [Behind your own proxy](#behind-your-own-proxy).                 |
| Disk full                                      | Old images: `docker image prune`. Many backups: lower `BACKUP_KEEP`. Otherwise grow the disk.                                               |
| After an upgrade something is wrong            | `incursion upgrade <previous version>`; or `incursion restore` the backup the upgrade made first.                                           |
| Server rebooted and nothing came back          | Docker is not enabled at boot: `sudo systemctl enable --now docker`.                                                                        |

## Differences from the hosted (Cloudflare) version

- **No workspace limit.** On Cloudflare one person can own up to 10 workspaces; here, as many as
  they like.
- **No storage ceiling.** The Cloudflare build refuses uploads near R2's free tier; a server is
  limited only by its disk. An instance admin can set a storage limit for each workspace. One file
  can be up to 25 MB, as on Cloudflare. Files are stored in SQLite on the volume, in 1 MB chunks.
- **Presigned upload links** (`/files/upload-url`, `/files/download-url`, used only by API
  clients) answer `503 storage_not_configured`. The web app uploads through the server and is
  not affected.
- **Usage alerts** that read Cloudflare analytics do not apply. The hourly jobs still run.
- **Email to work item does not work.** It relies on Cloudflare Email Routing, and this server does not
  receive email, so projects show only their secret web address. To create items from a mailbox, have an
  automation tool that reads it (n8n, for example) post `{ "title", "description" }` to that address.
- **Outbound network.** The app reaches public internet addresses only. Webhooks to machines on
  your private network are blocked; widen `allow` in
  [workerd.capnp](../apps/edge/selfhost/workerd.capnp) and build your own image if you need them.

## How it works

[apps/edge/selfhost/](../apps/edge/selfhost/) swaps the three Cloudflare-only pieces:

| Cloudflare               | Self-hosted                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| R2 bucket `FILES`        | `FilesDO` ([files.ts](../apps/edge/selfhost/files.ts)): files in SQLite on the volume       |
| Static assets binding    | A workerd disk service holding the web build ([assets.ts](../apps/edge/selfhost/assets.ts)) |
| Cron Trigger `7 * * * *` | `CronDO`: an alarm at minute 7 of every hour that re-arms itself                            |

[bin/incursion-entrypoint](../apps/edge/selfhost/bin/incursion-entrypoint) creates the secrets
on first start, runs workerd, and makes and restores backups.

Build the image yourself from the repository root:

```sh
docker build -f apps/edge/selfhost/Dockerfile -t incursion .
```

Tests for file storage, the cron schedule and client addresses:
`cd apps/edge/selfhost && ../node_modules/.bin/vitest run`.
