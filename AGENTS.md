# Working on Incursion

Notes for people and coding agents. What is here is what runs; anything not listed was removed.

## What runs

| Path                           | What it is                                                                                                                                                                                                              |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/edge`                    | The whole backend: one Cloudflare Worker with Durable Objects. `AuthDO` (one, global) holds accounts, sessions and the workspace list; `WorkspaceDO` (one per workspace) holds that workspace's data in its own SQLite. |
| `apps/web`                     | The browser app (Vite). It talks only to `apps/edge`. **Instance admin screens live here** (Help menu, Home banner), backed by `/api/admin/*` in `apps/edge/src/index.ts`. There is no separate admin app.              |
| `apps/android`                 | The website as an Android app, configuration only and outside the pnpm workspace. To build it: `apps/android/README.md`.                                                                                                |
| `packages/edge-sync`           | The sync client, run in a Web Worker (`apps/web/core/edge/sync.worker.ts`) over `/api/workspaces/:slug/ws`.                                                                                                             |
| `apps/edge/selfhost`           | The same Worker on `workerd` for self-hosting: files on disk instead of R2, a timer object instead of Cron. Not a second backend.                                                                                       |
| `deploy/docker`, `deploy/helm` | The self-hosted install around that image. Guide: `docs/self-hosting.md`.                                                                                                                                               |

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
pnpm turbo run check:types --filter=web --filter=edge --filter=@plane/edge-sync
pnpm --filter=edge test
pnpm --filter=@plane/edge-sync test
```

Self-host changes: `deploy/docker/smoke.sh IMAGE`, and `deploy/docker/upgrade-test.sh OLD_IMAGE NEW_IMAGE` (CI runs both).

Pull requests go to `main`; nothing is pushed to `main` directly.
