# Deploying Qwertyqas

> **Self-hosting Incursion?** Use [docker/](docker/) (one command on a Linux server) or the
> [helm/incursion](helm/incursion/) chart, described in
> [docs/self-hosting.md](../docs/self-hosting.md). The rest of this page is the older
> Django/VM setup, kept until it is removed (docs/edge-rewrite.md).

Status (2026-11-04): the front end goes to Vercel (`vercel.ts`); the backend runs on one VM
with Docker Compose ([vm/README.md](vm/README.md)). Nothing has been provisioned yet.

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
                                                                      └─ Postgres, Valkey
                                                   object storage (S3-compatible, outside the VM)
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

Every backend process (api, worker, migrate) gets these from `deploy/vm/.env` on the server,
never from a committed file (template: [vm/.env.example](vm/.env.example)):

| Variable                                     | Value                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| `REQUIRE_SECURE_SETTINGS`                    | `1`. Startup fails unless the rows below are safe.                             |
| `DEBUG`                                      | `0`                                                                            |
| `SECRET_KEY`                                 | 50+ random characters (generate below)                                         |
| `CORS_ALLOWED_ORIGINS`                       | `https://app.example.com`. HTTPS only, which turns on Secure cookies and HSTS. |
| `ALLOWED_HOSTS`                              | `api.example.com,live.example.com,api` (no `*`; `api` is the internal name)    |
| `WEB_URL`, `APP_BASE_URL`                    | `https://app.example.com`                                                      |
| `ADMIN_BASE_URL`, `SPACE_BASE_URL`           | `https://app.example.com` (paths are appended)                                 |
| `COOKIE_DOMAIN`                              | `.example.com`                                                                 |
| `LIVE_SERVER_SECRET_KEY`                     | Random, shared by api and live                                                 |
| `POSTGRES_PASSWORD`, `AWS_SECRET_ACCESS_KEY` | Random / issued by the storage provider, not template defaults                 |
| `SECURE_SSL_REDIRECT`                        | `0`. Caddy terminates TLS and redirects HTTP itself.                           |
| `SECURE_HSTS_INCLUDE_SUBDOMAINS`             | `0` until every subdomain is HTTPS-only                                        |

The live container needs `CORS_ALLOWED_ORIGINS=https://app.example.com`,
`LIVE_SERVER_SECRET_KEY` and `API_BASE_URL=http://api:8000`.

Generate secrets on the host, not in a chat or a committed file:

```bash
openssl rand -hex 32
```

`REQUIRE_SECURE_SETTINGS` is enforced in `apps/api/plane/settings/production.py`; the
checks are in `apps/api/plane/settings/security.py`. Error messages name variables, never values.

Object storage: the browser uploads straight to the bucket with a presigned **POST**, so the
provider must support POST form uploads (Cloudflare R2 does not) and the bucket needs a CORS
rule for `https://app.example.com`. Details and options: [vm/README.md](vm/README.md#3-object-storage).

## Backend hosting

One VM (Oracle Cloud Always Free arm64, or a ~€5 Hetzner VPS) running
[vm/docker-compose.yml](vm/docker-compose.yml): Caddy, api, worker (Celery + beat on the Valkey
broker; RabbitMQ removed), live, space, Postgres, Valkey and a nightly backup job. All images
are built from this repository, never from upstream `makeplane/*` images. Setup, DNS, updates,
backup/restore and logs: [vm/README.md](vm/README.md). This replaces the earlier Railway plan.
