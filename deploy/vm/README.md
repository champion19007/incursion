# Qwertyqas on one VM

The whole backend runs on one small Linux server with Docker Compose. The web front end
stays on Vercel (`vercel.ts`, see [../README.md](../README.md)).

```
browser ──https──► app.example.com (Vercel: web + /god-mode)
                      │  /api /auth /spaces  (Vercel rewrite)
                      ▼
                   api.example.com ─┐
browser ══wss══►  live.example.com ─┤  this VM: Caddy (80/443, Let's Encrypt)
                                    ├─ api      Django/gunicorn, 2 workers
                                    ├─ worker   Celery worker + beat (exactly one)
                                    ├─ live     collaborative editor (Hocuspocus)
                                    ├─ space    public pages (/spaces)
                                    ├─ postgres 15   (named volume, not published)
                                    ├─ valkey        (cache + Celery broker, not published)
                                    └─ backup        nightly pg_dump → object storage
object storage (S3-compatible, outside the VM): uploads and backups
```

Compared with the earlier Railway plan, RabbitMQ is gone (Celery uses Valkey database 1
via `AMQP_URL=redis://valkey:6379/1`), beat runs inside the worker, and there is no MinIO.

## 1. Server

| Option                                      | Size           | Notes                                                |
| ------------------------------------------- | -------------- | ---------------------------------------------------- |
| Oracle Cloud Always Free, Ampere A1 (arm64) | 2 OCPU / 12 GB | Free; capacity is sometimes unavailable in a region. |
| Hetzner CAX11 (arm64) or CX23 (amd64)       | 2 vCPU / 4 GB  | About €5/month. Add the swap file below.             |

Images are always built on the server itself by `docker compose build` (or `up --build`), for
the server's own architecture; nothing is pulled from a registry. CI
(`.github/workflows/vm-stack.yml`) checks every image on amd64 and api, proxy and backup on
arm64 too. The arm64 builds of live and space are **not** checked in CI (they hang under QEMU
emulation), so on an arm64 server such as Oracle's, run the check in
[Verify an arm64 server](#verify-an-arm64-server) after the first deploy.
Running memory with the limits in `docker-compose.yml` is about 1.5–2 GB; image builds need more.

On Ubuntu 24.04:

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"   # log out and back in
```

Swap for 4 GB servers (the front-end builds of live/space need it):

```bash
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Firewall: allow 22, 80 and 443 (TCP) and 443 (UDP, HTTP/3). Nothing else.

```bash
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443 && sudo ufw enable
```

Oracle Cloud also needs ingress rules for 80/443 in the subnet's security list, and its Ubuntu
images ship iptables rules that block them:

```bash
sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443 -j ACCEPT
sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

## 2. DNS

Use one registrable domain so the session cookie can reach the editor's websocket host
(see "Live editor websocket" in [../README.md](../README.md)):

| Name               | Type                            | Target                                     |
| ------------------ | ------------------------------- | ------------------------------------------ |
| `app.example.com`  | CNAME                           | as shown by Vercel when you add the domain |
| `api.example.com`  | A (and AAAA if the VM has IPv6) | the VM's public IP                         |
| `live.example.com` | A (and AAAA)                    | the VM's public IP                         |

With Cloudflare DNS, set `api` and `live` to **DNS only** (grey cloud). Caddy then gets its
own Let's Encrypt certificates over port 80/443.

`COOKIE_DOMAIN=.example.com` in `.env` shares the session and CSRF cookies across
`app.`, `api.` and `live.`. They stay `Secure`, `HttpOnly` and `SameSite=Lax`. The live
server only accepts websocket upgrades whose `Origin` is in `CORS_ALLOWED_ORIGINS`.

## 3. Object storage

**Important: Cloudflare R2 cannot store uploads for this version of Qwertyqas.** Plane's
upload API (`apps/api/plane/settings/storage.py`, `generate_presigned_post`) has the browser
send files with a presigned **POST** form. Cloudflare's R2 presigned URL documentation says
POST multipart form uploads are not supported, so every attachment, avatar and image
upload would fail on R2. Pick one of:

| Option                                       | Uploads                                            | Notes                                                           |
| -------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------- |
| Oracle Object Storage (S3 compatibility API) | POST supported per Oracle's docs                   | Included in Oracle Always Free. Not yet tested with this stack. |
| AWS S3                                       | POST supported (the API Plane was written against) | Pay per GB; usually cents per month at this size.               |
| Change uploads to presigned PUT              | —                                                  | Code change in the API and web client; not done here.           |

R2 still works for **backups** (they use PUT), so `BACKUP_S3_BUCKET` may point at R2 while
uploads go elsewhere. That needs separate credentials and is not wired up yet.

Whatever the provider, the bucket stays **private** (downloads use presigned GET URLs) and
needs a CORS rule for the app origin, because the browser talks to the bucket directly:

```json
[
  {
    "AllowedOrigins": ["https://app.example.com"],
    "AllowedMethods": ["GET", "HEAD", "PUT", "POST"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

On R2: bucket → Settings → CORS policy, paste the JSON above. Create an API token with
"Object Read & Write" limited to the bucket; it gives `AWS_ACCESS_KEY_ID` and
`AWS_SECRET_ACCESS_KEY`. Endpoint: `https://<account id>.r2.cloudflarestorage.com`,
`AWS_REGION=auto`.

## 4. Configure

```bash
git clone https://github.com/champion19007/qwertyqas.git && cd qwertyqas/deploy/vm
cp .env.example .env && chmod 600 .env
# Generate the three secrets on the server; nothing is printed:
for v in SECRET_KEY LIVE_SERVER_SECRET_KEY POSTGRES_PASSWORD; do
  sed -i "s|^$v=.*|$v=$(openssl rand -hex 32)|" .env
done
nano .env   # domains, CERT_EMAIL, storage endpoint/bucket/keys
grep -nE '^[A-Z0-9_]+=.*CHANGE_ME' .env   # must print nothing
```

`REQUIRE_SECURE_SETTINGS=1` stays on: the API refuses to start if `SECRET_KEY` is weak,
`DEBUG` is not 0, a CORS origin is not HTTPS, `ALLOWED_HOSTS` contains `*`, or a base URL is
plain HTTP. `docker compose logs migrate api` shows which variable is wrong.

On Vercel (Project → Settings → Environment Variables), then redeploy:

| Variable                       | Value                      |
| ------------------------------ | -------------------------- |
| `BACKEND_ORIGIN`               | `https://api.example.com`  |
| `VITE_WEB_BASE_URL`            | `https://app.example.com`  |
| `VITE_LIVE_BASE_URL`           | `https://live.example.com` |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`                        |

## 5. First deploy

```bash
docker compose up -d --build      # first build: 20–40 minutes on 2 vCPUs
docker compose ps                  # migrate: Exited (0); everything else: running
curl -fsS https://api.example.com/api/instances/ >/dev/null && echo API OK
```

Then open `https://app.example.com/god-mode/` and create the instance administrator.
Configure SMTP there if you want invitation and notification e-mails.

### Verify an arm64 server

CI does not build the live and space images for arm64, so the first build on an arm64 server
(Oracle Ampere, Hetzner CAX) is their test. Run it once after the first deploy, and again
after any update that touches `apps/live`, `apps/space`, `packages/` or `pnpm-lock.yaml`:

```bash
uname -m                                            # aarch64
docker compose build live space                     # must finish without errors
docker image inspect --format '{{.Architecture}}' qwertyqas/live:local qwertyqas/space:local   # arm64, arm64
docker compose up -d live space
docker compose ps live space                        # both: running
curl -fsS https://live.example.com/live/health && echo LIVE OK
curl -fsS -o /dev/null -w '%{http_code}\n' https://api.example.com/spaces/   # 200
```

Then open a page in two browser tabs and check that an edit in one appears in the other
(this exercises the live server's collaboration websocket).

If the build stalls at `pnpm fetch` or runs out of memory, check that the swap file above is
active (`swapon --show`) and run `docker compose build --progress=plain live` to see the step.

## 6. Migrations

The one-shot `migrate` service runs `manage.py migrate` on every `docker compose up`;
`api` and `worker` start only after it exits successfully. To run it by hand:

```bash
docker compose run --rm migrate
docker compose exec api python manage.py showmigrations db | tail
```

## 7. Updates

```bash
cd qwertyqas && git pull
cd deploy/vm && docker compose run --rm backup backup   # fresh backup first
docker compose up -d --build
docker image prune -f
```

## 8. Backup and restore

The `backup` service runs `pg_dump` (custom format, compressed) at 02:15 UTC every day,
uploads it to `s3://$AWS_S3_BUCKET_NAME/backups/postgres/` and deletes dumps older than 14
days. Change with `BACKUP_CRON`, `BACKUP_KEEP_DAYS`, `BACKUP_S3_BUCKET`, `BACKUP_S3_PREFIX`.

```bash
docker compose run --rm backup backup           # back up now
docker compose run --rm backup restore list     # list dumps
docker compose logs backup                      # nightly runs
```

Restore (replaces the whole database):

```bash
docker compose stop api worker live
docker compose run --rm backup restore latest --yes
#   or: ... restore plane-20261104T021500Z.dump --yes
docker compose up -d
```

Uploaded files live in object storage and are not part of the dump; keep the bucket.
Test a restore every few months, ideally on a second VM with a copy of `.env`.

## 9. Logs and checks

```bash
docker compose ps
docker compose logs -f --tail=100 api           # also: worker, live, space, proxy, backup
docker compose logs worker | grep "Sending due task"   # Celery beat (every 5 and 15 min jobs)
docker stats --no-stream
```

## Do not

- **Scale `worker`.** It embeds Celery beat (`-B`); a second replica would run every
  scheduled job twice. Add a separate beat-less worker service if you need more throughput.
- Publish Postgres or Valkey ports, or commit `.env`.
- Move Postgres to a scale-to-zero service: beat runs jobs every 5 and 15 minutes, so the
  database never sleeps.
