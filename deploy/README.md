# Deploying Qwertyqas

Status (2026-11-03): front-end configuration is in the repository; **nothing has been created
on any provider yet**. The backend host and the domain still have to be chosen.

## Architecture

```
                         https://app.<domain>   (Vercel, static)
 browser ─────────────►  /            apps/web   SPA
                         /god-mode/   apps/admin SPA
                         /api/*  ┐
                         /auth/* ├─ Vercel rewrite (HTTP proxy) ─►  https://api.<domain>
                         /spaces*┘                                    Caddy (apps/proxy)
                                                                      ├─ api (Django/gunicorn)
 browser ═══ wss://live.<domain>/live/collaboration ═══════════════►  ├─ live (Hocuspocus)
                                                                      ├─ space (React Router SSR)
                                                                      ├─ worker + beat (Celery)
                                                                      └─ Postgres, Valkey, RabbitMQ,
                                                                         object storage
```

- The browser only talks to `app.<domain>` for HTTP. Django's `session-id` and `csrftoken`
  cookies are therefore first-party for the app domain.
- `apps/space` uses a server loader (link-preview metadata), so it is not a static build. It
  runs on the backend host and Vercel proxies `/spaces` to it.
- Vercel caches external rewrite responses by default for new projects. `vercel.ts` turns that
  off for `/api`, `/auth` and `/spaces` (`x-vercel-enable-rewrite-caching: 0`), because those
  responses depend on the signed-in user.

## Vercel project

Configuration: [`vercel.ts`](../vercel.ts) (compiled by Vercel at build time) and
[`vercel/build.mjs`](vercel/build.mjs), which builds web and admin and assembles
`deploy/vercel/output`.

Project settings: Root Directory = repository root, Framework = Other, Node.js 22.x.

| Variable                       | Example                    | Purpose                                                              |
| ------------------------------ | -------------------------- | -------------------------------------------------------------------- |
| `BACKEND_ORIGIN`               | `https://api.example.com`  | Rewrite target for `/api`, `/auth`, `/spaces`. Build fails if unset. |
| `VITE_WEB_BASE_URL`            | `https://app.example.com`  | Canonical/OG URL baked into the client.                              |
| `VITE_LIVE_BASE_URL`           | `https://live.example.com` | Websocket host for the live editor (see below).                      |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`                        | Lets Vercel use the pnpm version pinned in `package.json`.           |

None of these are secrets. The client is built with an empty `VITE_API_BASE_URL`, so every API
call is same-origin.

## Live editor websocket

Vercel rewrites cannot proxy websockets, so the editor connects straight to the backend:
`VITE_LIVE_BASE_URL` + `/live/collaboration` → `wss://live.<domain>/live/collaboration`.

The editor does not send credentials in its token. The live server reads the `session-id`
cookie from the websocket upgrade request and calls the API with it. The cookie is HttpOnly, so
JavaScript cannot forward it. The browser must therefore send the cookie to the live host:

1. Put the app and backend on **one registrable domain you control**, e.g. `app.example.com`
   (Vercel) plus `api.example.com` and `live.example.com` (backend). `*.vercel.app` plus a
   provider subdomain cannot work, because cookies cannot be shared across those sites.
2. Set `COOKIE_DOMAIN=.example.com` on the API so the session and CSRF cookies go to sibling
   subdomains. They stay `Secure`, `HttpOnly` and `SameSite=Lax`, and are still first-party.
3. The live server now rejects websocket upgrades whose `Origin` is not in its
   `CORS_ALLOWED_ORIGINS` (`apps/live/src/lib/origin.ts`). This blocks cross-site websocket
   hijacking with a domain-wide cookie. Set it to `https://app.example.com`.

`live.example.com` and `api.example.com` can be the same Caddy host; Caddy already routes
`/live/*` to the live container. A separate name only keeps the URLs readable.

Rejected alternatives: Vercel Functions cannot hold long-lived websockets. Putting the app
behind the backend proxy as well would leave Vercel serving nothing.

## Production settings (ROADMAP item 14)

Every backend process (api, worker, beat, migrator) must get these from the host's secret store,
never from a committed file:

| Variable                                                          | Value                                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `REQUIRE_SECURE_SETTINGS`                                         | `1`. Startup fails unless the rows below are safe.                             |
| `DEBUG`                                                           | `0`                                                                            |
| `SECRET_KEY`                                                      | 50+ random characters (generate below)                                         |
| `CORS_ALLOWED_ORIGINS`                                            | `https://app.example.com`. HTTPS only, which turns on Secure cookies and HSTS. |
| `ALLOWED_HOSTS`                                                   | `api.example.com,live.example.com` (no `*`)                                    |
| `WEB_URL`, `APP_BASE_URL`                                         | `https://app.example.com`                                                      |
| `ADMIN_BASE_URL`, `SPACE_BASE_URL`                                | `https://app.example.com` (paths are appended)                                 |
| `COOKIE_DOMAIN`                                                   | `.example.com`                                                                 |
| `LIVE_SERVER_SECRET_KEY`                                          | Random, shared by api and live                                                 |
| `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD`, `AWS_SECRET_ACCESS_KEY` | Random, not the template defaults                                              |
| `SECURE_SSL_REDIRECT`                                             | `0`. Caddy terminates TLS and redirects HTTP itself.                           |
| `SECURE_HSTS_INCLUDE_SUBDOMAINS`                                  | `0` until every subdomain is HTTPS-only                                        |

The live container needs `CORS_ALLOWED_ORIGINS=https://app.example.com`,
`LIVE_SERVER_SECRET_KEY` and `API_BASE_URL=http://api:8000`.

Generate secrets on the host, not in a chat or a committed file:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(64))"
```

`REQUIRE_SECURE_SETTINGS` is enforced in `apps/api/plane/settings/production.py`; the
checks are in `apps/api/plane/settings/security.py`. Error messages name variables, never values.

Still to verify on the real host: object-storage uploads. Presigned upload URLs point at the
backend's storage endpoint, so the bucket needs a CORS rule for `https://app.example.com`.

## Backend hosting: Railway

Decision (2026-11-03): Railway, Hobby plan, estimated $20–40/month by usage. Not provisioned yet.
Images are built from this repository. Do not use `deployments/cli/community`: it pulls upstream
`makeplane/*` images, which contain none of the Qwertyqas features.

| Service         | Source (build context → Dockerfile)                | Start command / notes                                                                                         |
| --------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `proxy`         | repo root → `deploy/railway/Dockerfile.proxy`      | The only public service. Routes `/api`, `/auth`, `/static`, `/spaces`, `/live`.                               |
| `api`           | `apps/api` → `Dockerfile.api`                      | Default command. Pre-deploy: `./bin/docker-entrypoint-migrator.sh`.                                           |
| `worker`        | `apps/api` → `Dockerfile.api`                      | `celery -A plane worker -l info --concurrency=2`. Without the cap, Celery starts one process per visible CPU. |
| `beat`          | `apps/api` → `Dockerfile.api`                      | `./bin/docker-entrypoint-beat.sh`                                                                             |
| `live`          | repo root → `apps/live/Dockerfile.live`            | `LIVE_BASE_PATH=/live`                                                                                        |
| `space`         | repo root → `apps/space/Dockerfile.space`          | Server-rendered public pages under `/spaces`.                                                                 |
| Postgres, Redis | Railway database services                          | Referenced through Railway variables.                                                                         |
| RabbitMQ        | `rabbitmq:3.13.6-management-alpine` image + volume |                                                                                                               |
| Bucket          | Railway Storage Bucket (S3-compatible)             | `USE_MINIO=0`, `AWS_S3_ENDPOINT_URL`/keys from the bucket's variables.                                        |

Secrets are generated inside Railway with `${{secret(64)}}`. Shared values use reference
variables, for example `LIVE_SERVER_SECRET_KEY=${{api.LIVE_SERVER_SECRET_KEY}}` on `live`.
They are never printed or committed.

### Test stage on free URLs (before the custom domain)

The backend runs on the proxy's `*.up.railway.app` address and the front end on `*.vercel.app`.
Everything except live co-editing of pages works. Co-editing needs the shared cookie domain
described above, so it waits for the custom domain.

- Vercel: `BACKEND_ORIGIN=https://<proxy>.up.railway.app`,
  `VITE_WEB_BASE_URL=https://<vercel host>`, `VITE_LIVE_BASE_URL=https://<proxy>.up.railway.app`.
- API: `CORS_ALLOWED_ORIGINS=https://<vercel host>`, `ALLOWED_HOSTS=<proxy>.up.railway.app`,
  `WEB_URL`/`APP_BASE_URL`/`ADMIN_BASE_URL`/`SPACE_BASE_URL=https://<vercel host>`. Leave
  `COOKIE_DOMAIN` unset.
- Live: `CORS_ALLOWED_ORIGINS=https://<vercel host>`.

Switching to the custom domain later only changes these variables and adds DNS records. No code
changes are needed.
