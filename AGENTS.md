# Working on Incursion

Notes for people and coding agents. What is here is what runs; anything not listed was removed.

## What runs

| Path                           | What it is                                                                                                                                                                                                              |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/edge`                    | The whole backend: one Cloudflare Worker with Durable Objects. `AuthDO` (one, global) holds accounts, sessions and the workspace list; `WorkspaceDO` (one per workspace) holds that workspace's data in its own SQLite. |
| `apps/web`                     | The browser app (Vite). It talks only to `apps/edge`. **Instance admin screens live here** (Help menu, Home banner), backed by `/api/admin/*` in `apps/edge/src/routes/instance.ts`. There is no separate admin app.    |
| `apps/android`                 | The website as an Android app, configuration only and outside the pnpm workspace. To build it: `apps/android/README.md`.                                                                                                |
| `packages/edge-sync`           | The sync client, run in a Web Worker (`apps/web/core/edge/sync.worker.ts`) over `/api/workspaces/:slug/ws`.                                                                                                             |
| `apps/edge/selfhost`           | The same Worker on `workerd` for self-hosting: files on disk instead of R2, a timer object instead of Cron. Not a second backend.                                                                                       |
| `deploy/docker`, `deploy/helm` | The self-hosted install around that image. Guide: `docs/self-hosting.md`.                                                                                                                                               |

## Where to change things

| To change                                       | Look in                                                                                                                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A server address (`/api/...`)                   | `apps/edge/src/routes/`, one file per area. `router.ts` holds the table, `caller.ts` answers who is asking and what they may do. A new file is imported in `src/index.ts`. |
| Accounts, sign-in, sessions                     | `apps/edge/src/auth/`                                                                                                                                                      |
| What a workspace stores, its rules and its sync | `apps/edge/src/workspace/`                                                                                                                                                 |
| The AI agent, and tools for other AI apps       | `apps/edge/src/agent/`, `apps/edge/src/mcp/`                                                                                                                               |
| Backups, alerts, hourly jobs                    | `apps/edge/src/ops/`                                                                                                                                                       |
| How a screen's call is answered in the browser  | `apps/web/core/edge/*-routes.ts`, from the synced copy. A new file is imported in `adapter.ts`.                                                                            |
| A page and its address                          | `apps/web/app/` (pages), `apps/web/app/routes/` (addresses)                                                                                                                |
| What a page is made of                          | `apps/web/core/components/`, one folder per feature                                                                                                                        |
| Data the screens share                          | `apps/web/core/store/`, read through the hooks in `apps/web/core/hooks/store/`                                                                                             |
| Buttons, dialogs and other shared parts         | `packages/propel`; older ones are in `packages/ui`                                                                                                                         |
| The text editor                                 | `packages/editor`                                                                                                                                                          |
| Text on screen                                  | `packages/i18n/src/locales/<language>/`: change `en` first, then the others                                                                                                |
| Colors, fonts and sizes                         | `packages/tailwind-config`                                                                                                                                                 |

Operating the hosted version: `docs/operations.md`.

## Rules that are easy to break

- **Durable Object migrations in `apps/edge/wrangler.jsonc` are append-only.** Never edit or remove an existing entry; add a new tag. The same goes for `selfhost/workerd.capnp` unique keys: changing one orphans the stored data.
- **Database migrations are kept forever.** `WORKSPACE_MIGRATIONS` (`src/workspace/schema.ts`) and `AUTH_MIGRATIONS` (`src/auth/schema.ts`) only grow; never change a released migration. `test/migrations.test.ts` upgrades a version-1 database to the latest and compares it with a new one.
- **A synced column needs four changes:** the server migration, `FIELDS` in `src/workspace/sync/model.ts`, `packages/edge-sync/src/client-schema.ts`, and a bump of `CLIENT_SCHEMA_VERSION`. The bump also makes open tabs on older code reload (the server answers their `hello` with `reload`).
- **Instance admins:** with `INSTANCE_ADMIN_EMAILS` set, only listed addresses are admins; without it, the first account is. Check admin with `requireInstanceAdmin` on every `/api/admin/*` route.
- **Every workspace route must check membership and role** through the workspace object; never trust a workspace ID or slug from the request alone.

## Checks before a pull request

```bash
pnpm install --frozen-lockfile
pnpm turbo run check:types --filter=web --filter=edge --filter=@incursion/edge-sync
pnpm --filter=edge test
pnpm --filter=@incursion/edge-sync test
```

Self-host changes: `deploy/docker/smoke.sh IMAGE`, and `deploy/docker/upgrade-test.sh OLD_IMAGE NEW_IMAGE` (CI runs both).

Pull requests go to `main`; nothing is pushed to `main` directly.
