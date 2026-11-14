# Handoff: next 2–3 days of work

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
`66f470c` favourites and mentions, `0bad817` docs with live co-editing.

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
   latest is v23).
5. `model.ts`: `FIELDS`, a `case` in `prepare()`, and visibility in `audienceOf`,
   `snapshotFor`, `mayReplay`.
6. Browser: routes file, mappers, and the test fake (`apps/web/core/edge/test-utils.ts`,
   `FakeServer.commit` must fill fields the server sets, such as `user_id`, `project_id`).
7. Tests on both sides (see below).

## Running and checking

From the repo root (Windows, Git Bash):

```bash
# server tests (about 270) and typecheck
cd apps/edge && npx vitest run && npx tsc --noEmit -p .
# browser-route tests (about 130) and typecheck
cd apps/web && npx vitest run && npx tsc --noEmit -p .
cd packages/edge-sync && npx tsc --noEmit -p .
# format and lint the files you changed (the pre-commit hook does the same)
npx oxfmt <files> && npx oxlint --deny-warnings <files>
# build the web app for edge, then run everything locally on http://127.0.0.1:8787
VITE_BACKEND=edge VITE_API_BASE_URL= pnpm --filter=web build
pnpm --filter=edge dev:local --no-build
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
  run it instead.

## Tasks, in order

### 1. Core cleanup (about 1–1.5 days)

Each is small. Add a test for each and check it in the browser.

1. **Attachment files are orphaned.** Deleting a work item attachment (or its work item or
   project) leaves the file in R2 (`env.FILES`). Delete files whose `work_item_attachments` row
   is gone, for example in the daily housekeeping in `workspace-do.ts` (`alarm()`), using the
   workspace prefix from `apps/edge/src/r2.ts`.
2. **Cycle and module estimate totals show 0.** Fill the estimate totals Plane's cycle and
   module screens read, in `apps/web/core/edge/planning-routes.ts`, from `work_items.estimate_point`
   joined to `estimate_points.value`.
3. **Intake for guests.** Guests can't file intake requests. Plane allows guests to create
   intake items in projects with intake on; mirror its rule in the `intake_item` case of
   `prepare()` (`model.ts`), and in the work-item create path it uses.
4. **Triage state.** New intake requests use the default state. Add a per-project Triage state
   (Plane's `triage` group) created when intake is switched on, used for intake items, hidden
   from normal lists.
5. **Doc preview from live edits.** `pages.description_html` only updates on fallback saves.
   After live edits (`docMessage` in `workspace-do.ts`), update it on a debounce. Simplest:
   convert the Yjs state to HTML on the server with `@hocuspocus/transformer` if it runs in
   Workers; otherwise have the browser send the editor's HTML through the existing PUT
   `/pages/:id/content` route every so often while connected.
6. **Mention text.** Mention notifications read "Alice commented Please review." because the
   mentioned name is not text. In `excerpt()` (`sync/notifications.ts`), replace
   `<mention-component entity_identifier="…">` with `@<display name>` before stripping tags.
7. **Doc version history (optional if time is short).** `GET .../pages/:id/versions/` answers
   `[]` (`apps/web/core/edge/page-routes.ts`). Store a snapshot of `page_contents.state` at most
   every N minutes of editing, list and restore them.

### 2. Automation, first version (about 1–1.5 days for a working first cut)

Rules: **when** something happens, **if** conditions hold, **then** do actions.

- New synced entity `automation_rule` (project-scoped; project admins edit; members see) with
  `name`, `enabled`, `trigger` (JSON), `conditions` (JSON), `actions` (JSON). Follow the
  checklist above.
- Run rules on the server right after a change is committed, in `engine.ts`, next to where
  notifications and activity are produced. Actions are ordinary operations committed with
  `commitSystem()` as an "automation" actor, so permissions, sync and history keep working.
- Loop guard: an action's own changes must not trigger rules again more than a fixed depth
  (for example 3), and never the same rule twice for one original change.
- First triggers: work item created, state changed, field changed, comment added. (Due-date
  and scheduled triggers use the workspace alarm; leave for later.)
- First conditions: field equals or in (state, priority, labels, assignee), parent/sibling
  state ("all siblings done").
- First actions: set field, assign, add label, add comment, move to cycle, notify.
- A run log table (server only) with rule, time, outcome; show the last runs in settings.
- Browser: routes for the rules, and a simple settings screen under project settings. Plane
  has no automation screen to reuse beyond "auto-archive/auto-close"; keep the first screen
  plain (list of rules, a form with three dropdown sections).
- Example rule to prove it end to end: when a work item moves to a completed state and every
  sibling under its parent is completed, move the parent to completed and comment
  "All sub-items finished".

### Later (not for these 2–3 days)

- Speed and keyboard: load screens in the background after sign-in; a shortcut for every action.
- Public REST API on the API tokens, then an MCP server, then the AI agent (Claude API).
- Ready to sell: Stripe billing and plans, two-factor, SSO, audit log, export and account
  deletion, legal pages (AGPL: source must stay available), status page, landing page.
- Deeper modules: OpenProject-style scheduling, service-desk SLAs, rest of Taiga parity.

### Open decisions (ask the owner, do not decide)

- Which are the other 3–4 tools to combine?
- Bring back time tracking as an optional module, or not?
- Sell hosted, as support for self-hosting, or both?
- Agent AI costs: included in plans, the workspace's own API key, or both?
- Should "ready to sell" come before the agent?
