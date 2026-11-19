# Handoff: what exists and what to do next

Read this first. It says what exists, how to run and check it, the rules of this repository, and
what to do next, in order. Stop at the end of a numbered task, run the checks, and leave the
working tree clean enough that the owner can review one task at a time.

## What this is

Qwertyqas is a fork of Plane (AGPL-3.0) being turned into one commercial tool that combines
Plane, Linear, OpenProject, Taiga and Atlassian ideas, plus automation and an AI agent. The web
app is Plane's React app (`apps/web`). The backend that matters is the **edge backend**: a
Cloudflare Worker with Durable Objects (`apps/edge`), replacing Django. The web app talks to it
through browser-side routes (`apps/web/core/edge/*`) when built with `VITE_BACKEND=edge`.

Branch: `fix/ui-polish`, pushed to `origin` (`champion19007/qwertyqas`). Latest commits:
`9132495` cheaper fan-out per change (load), `ae1b799` automation, REST API, MCP server and
core cleanup.

## How the edge backend works (read before changing anything)

- **Worker** `apps/edge/src/index.ts`: HTTP routes, auth, files. Routes registered with
  `route(method, path, handler)`.
- **AuthDO** `apps/edge/src/auth/`: accounts, sessions, API tokens, email preferences.
- **WorkspaceDO** `apps/edge/src/workspace/workspace-do.ts`: one per workspace, SQLite inside.
  Holds all workspace data, sockets, alarms (email digests, daily housekeeping, backups).
- **Sync engine** `apps/edge/src/workspace/sync/`:
  - `model.ts`: `FIELDS` (which fields a client may write per entity, with parsers), `prepare()`
    (permission and validation per entity, returns `{fields, projectId, ownerId, resync}`),
    `audienceOf` (who receives a change), `snapshotFor` (full reload), `mayReplay` (catch-up).
  - `engine.ts`: commits operations; `commitSystem()` for server-made changes; writes activity
    (`activity.ts`) and notifications (`notifications.ts`) after each change.
- **Shared sync package** `packages/edge-sync/src/`: `types.ts` (`ENTITIES`), `apply.ts`
  (`applyCommitted`, table names, delete cascades, run on server _and_ browser),
  `client-schema.ts` (the browser's local SQLite copy, `CLIENT_SCHEMA_VERSION`).
- **Browser routes** `apps/web/core/edge/*-routes.ts`: answer Plane's REST calls from the local
  copy; writes go through `write(context, copy, entity, type, id, fields)`. Registered by import
  in `adapter.ts`. Server calls that are not sync (files, doc content) go through `IEdgeApi` in
  `session.ts`.
- **Docs live editing**: `/collaboration` socket speaks the Hocuspocus 2 protocol
  (`workspace/collab.ts`), document bytes stored in `page_contents` (`workspace/pages.ts`).

### Adding a synced entity (checklist)

1. Append the name to `ENTITIES` in `packages/edge-sync/src/types.ts` (append only; the sync
   format is frozen, never reorder or rename).
2. `apply.ts`: add to `TABLE`, to `TABLES_CHILDREN_FIRST`, and any delete cascade.
3. `client-schema.ts`: add the table and bump `CLIENT_SCHEMA_VERSION` (forces browsers to reload
   their copy).
4. New server migration at the end of `apps/edge/src/workspace/schema.ts` (forwards only; the
   latest is v26). Durable Object SQLite enforces foreign keys inside migrations, so add
   columns instead of rebuilding tables.
5. `model.ts`: `FIELDS`, a `case` in `prepare()`, and visibility in `audienceOf`,
   `snapshotFor`, `mayReplay`.
6. Browser: routes file, mappers, and the test fake (`apps/web/core/edge/test-utils.ts`,
   `FakeServer.commit` must fill fields the server sets, such as `user_id`, `project_id`).
7. Tests on both sides (see below).

## Running and checking

From the repo root (Windows, Git Bash):

```bash
# server tests (about 290) and typecheck
cd apps/edge && npx vitest run && npx tsc --noEmit -p .
# browser-route tests (about 145) and typecheck
cd apps/web && npx vitest run && npx tsc --noEmit -p .
cd packages/edge-sync && npx tsc --noEmit -p .
# format and lint the files you changed (the pre-commit hook does the same)
npx oxfmt <files> && npx oxlint --deny-warnings <files>
# build the web app for edge, then run everything locally on http://127.0.0.1:8787
VITE_BACKEND=edge VITE_API_BASE_URL= pnpm --filter=web build
pnpm --filter=edge dev:local --no-build
# load test against the local server (throwaway accounts, local only)
node apps/edge/smoke/load-test.mjs --stages 50,100,200 --doc-users 20
```

- Demo data: `pnpm --filter=edge seed:local` (with the app running) creates workspace `demo` with alice (admin), bob
  (member) and carol (guest); the password is in the header comment of `apps/edge/seed-local.mjs`.
- Check user-visible changes in a real browser (Playwright or similar), not only tests.
- A single test can be run with `npx vitest run test/<name>.test.ts`.

## Rules (the owner's, non-negotiable)

- Never commit or push unless the owner asks. Never push to the `plane-fork` remote.
- Stage explicit paths only (`git --literal-pathspecs add -- <paths>`). **Never stage anything
  under `packages/i18n/locales`** (it shows as deleted in `git status`; leave it alone).
- Never skip git hooks (`--no-verify`).
- Never read `dev/.env.local` and never paste secrets into chat, code or commits.
- Ask before destructive git operations (reset, force push, deleting branches).
- Don't send private repository content to outside services.
- Prefer the simplest code that works; remove code that is provably unused; never claim
  something works without checking it.

## Gotchas already hit

- Workers forbid random values at module load: never `new Y.Doc()`, `crypto.randomUUID()` etc.
  at the top level of a module. Tests do not catch this; `wrangler dev` refuses to start.
- In Workers tests, WebSocket frames arrive as `Blob` unless `socket.binaryType = "arraybuffer"`.
- Error bodies from the Worker are `{ error: "<code>" }`, not `{ code }`.
- The web app's `toSorted` is unavailable in its target; use `.filter(...).sort()` with an
  oxlint-disable comment, or compare as a `Set`.
- `apps/web/.env` points the docs editor at `localhost:3100/live`; the edge build ignores it
  (`isEdgeBackend` in `editor-body.tsx`). `/collaboration` is in `run_worker_first` in
  `apps/edge/wrangler.jsonc`.
- If a heredoc with quotes fails in Bash, write a small Python edit script to a temp file and
  run it instead. Python on Windows writes CRLF; convert back to LF afterwards.
- CPU profiling a local Worker: wrangler's inspector proxy (`ws://127.0.0.1:9229/ws`, header
  `origin: https://devtools.devprod.cloudflare.dev`) never answers `Profiler.enable` or
  `Profiler.start`, only `Profiler.stop`, so send the first two without waiting. It allows one
  client at a time and stops answering after hot reloads: restart the dev server first. Local
  JavaScript runs much slower than in production, so read a profile as shares, not timings.

## Done so far

- **Core cleanup:** orphaned R2 files removed by daily housekeeping, cycle and module estimate
  totals, guest intake, a per-project Triage state (`states.is_triage`, migration v24), doc
  previews updated from live edits, readable mention text, doc version history (v26).
- **Automation** (`workspace/sync/automation.ts`, tables v25): triggers (work item created,
  deleted, state or field changed, intake accepted, comment added), conditions (state, state
  group, priority, assignees, labels, parent state, all siblings done) and actions (set field,
  assign, add label, comment, move to cycle, notify). Every action is an ordinary operation made
  with the rule creator's permissions, so it passes the same checks as their own change. Loop
  guard and a run log; settings screen in the web app.
- **REST API** `/api/v1/...` on API tokens, and an **MCP server** at `/api/v1/mcp` with a CLI
  client in `packages/mcp`.
- **Speed:** background loading after sign-in, keyboard shortcuts, and cheaper fan-out per
  change (one workspace, 100 people: 59.5 to 78.3 changes a second).
- **Safety nets** (`apps/edge/src/ops`): nightly export, scheduled restore test, email alerts,
  runbook in `docs/operations.md`.

## What to do next, in order

1. **Security tests** of the edge app (auth, permissions per role, file access, REST API and
   MCP tokens, WebSocket and `/collaboration` sockets). Fix what is found, with a test each.
2. **The AI agent** (Claude API). It should act through the same operations as people, like
   automation does, so permissions and history keep working. The MCP tools are the starting
   point. Needs the owner's answer on who pays for AI usage (below).
3. **Ready to sell.** None of these exist yet:
   - account deletion and data export (required by law)
   - two-factor sign-in
   - audit log
   - Stripe billing and plans
   - SSO
   - legal pages (AGPL: source must stay available), status page, landing page
4. **Automation, second step:** due-date and scheduled triggers, run from the workspace alarm.
5. **Deeper modules:** OpenProject-style scheduling, service-desk SLAs, the rest of Taiga
   parity (`docs/taiga-parity-matrix.md`).
6. **Move to Cloudflare only:** the unchecked list in `docs/edge-rewrite.md`. Run the Phase 7
   data migration and check row counts, let the safety nets run for 7 days, switch DNS, then
   shut down the VM, Vercel and Django.

### Loose ends

- `git status` shows the i18n locale files as deleted. Leave them alone (see Rules).
- `node_modules` is behind the lockfile since `packages/mcp` was added: run `pnpm install`.
- The automatic security review plugin fails to sign in (HTTP 401); sign in again so commits
  are reviewed.
- Local dev data holds throwaway load-test accounts and an empty scratch workspace; reset it if
  it gets in the way. `apps/edge/.wrangler/profile-state` is the profiling server's data and
  can be deleted.

### Open decisions (ask the owner, do not decide)

- Which are the other 3–4 tools to combine?
- Bring back time tracking as an optional module, or not?
- Sell hosted, as support for self-hosting, or both?
- Agent AI costs: included in plans, the workspace's own API key, or both?
- Should "ready to sell" come before the agent?
