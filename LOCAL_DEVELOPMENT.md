# Qwertyqas local development

This is a source checkout of Plane v1.4.3 with a time-tracking feature in development.
Use Node >=22.18, the pnpm version pinned in package.json, Python >=3.12 for the environment-file
helper, and Docker Desktop running Linux containers. Backend Python runs inside Docker.

From PowerShell in this directory:

```powershell
.\start-local.ps1
```

The first run installs dependencies and builds the backend. Later runs can use
`./start-local.ps1 -SkipInstall` when dependencies have not changed.
For a stable application preview, use `./start-local.ps1 -SkipInstall -Stable`.
This builds and serves the web client on port 3000. It is a local preview, not a public
deployment; admin and collaboration servers can be run separately when needed.
Do not rebuild shared packages while development watchers serve an active review;
restart the watchers after a rebuild.
Dependency freshness checks warn rather than automatically reinstalling during parallel
Turbo tasks. Run pnpm install explicitly after dependency changes.

For a fresh database, either configure your administrator at http://localhost:3001/god-mode/
or run the optional demo seeder before creating your own administrator. This checkout
already has a labelled local demo; its generated login is saved in dev/.env.local.
Open http://localhost:3000 and sign in. Create a workspace, project and work item. The work-item details
include a Log time form and a link to the weekly timesheet. Time tracking also appears
in the project navigation. The first version's new screens use English labels.

The helper creates only missing .env files. Existing local configuration is preserved.
Startup waits for healthy database, Redis, RabbitMQ, storage and API services and for
successful migrations. The local API initializes Django once to reduce Windows bind-mount
startup time. Restart the API container after changing backend Python source.
Never commit .env files. Docker data persists in the plane-local project's named volumes.
This Windows checkout uses a directory junction for the upstream locale symlink at
packages/i18n/locales. That path is marked skip-worktree in the local Git index; the
upstream symlink remains in source history. Actual translation files are tracked normally.
Stop services without deleting data:

```powershell
docker compose -p plane-local -f docker-compose-local.yml -f docker-compose.product.yml stop
```

## Backend checks

The repository's isolated Docker test stack is documented in AGENTS.md. Run the feature
tests with:

```powershell
docker compose -p plane-tests -f docker-compose-test.yml -f docker-compose.product-test.yml run --rm api-tests pytest plane/tests/contract/app/test_time_entries.py
```

The new routes are under
`/api/workspaces/{slug}/projects/{project_id}/time-entries/` and `.../{entry_id}/`.
GET supports week_start, issue_id and scope=mine|project. Weeks run Monday through Sunday.
The web client also sends time_zone, a validated IANA timezone, for listing and saving
entries. Current-week boundaries and future-date validation use that timezone so the
live local clock and time tracking agree after midnight. Other clients retain the
server timezone when time_zone is omitted.
Only project administrators may request scope=project. PATCH and DELETE require ownership.

The test override also runs the RabbitMQ health check as its own service user to avoid a
root-owned Erlang cookie being created before startup on the test tmpfs mount.

The optional dev/seed_demo.py and dev/smoke_api.py scripts are local development tools.
The demo seeder refuses to modify an instance with another administrator and requires
ALLOW_LOCAL_DEMO=1 with Django debug settings. Its credentials file is dev/.env.local,
which Git ignores. The HTTP smoke script removes the time entry it creates.
After startup, run `./dev/seed-local.ps1` to create the labelled local demo, and
`./dev/smoke-local.ps1` to exercise real sign-in and time-entry requests.

## Goals, ideas and document templates

Migration 0124 adds project goals and ideas. Open **Goals & ideas** inside a project.
Members can create items; creators and project administrators can edit/archive them.
An idea can create one work item, preserving its source and adding it to a linked goal.
Goal progress reads live work-item completion. Guests and inactive members are denied.

Project **Pages** offers **Create a page from a template**, with seven original document
templates. These use the existing collaborative editor and page visibility settings.
The Pages API now validates and decodes initial document content before storage.

Run the integration checks in the isolated test stack:

```powershell
docker compose -p plane-tests -f docker-compose-test.yml -f docker-compose.product-test.yml run --rm api-tests pytest plane/tests/contract/app/test_planning.py plane/tests/contract/app/test_page_template_creation.py plane/tests/contract/app/test_time_entries.py
node --experimental-strip-types --test dev/tests/page-templates.test.mjs dev/tests/local-clock.test.mjs dev/tests/preview-routes.test.mjs
```

The complete feature inventory and remaining work are in FEATURE_INTEGRATION.md.

**Boards & canvases** adds structured board templates and typed card properties.
Migration 0125 adds boards and cards. The board API uses the same active membership
checks as planning. Only a board's creator or project administrator can change its
schema, archive or restore it; card creators/admins can change their cards. Cards link
to existing work items or convert into one work item. See the 17 board contract tests
in plane/tests/contract/app/test_boards.py.

Web builds compile into ignored apps/web/build-staging, then publish the completed
client into apps/web/build/client. The existing server keeps serving that directory
while the next bundle builds. Hashed assets are copied before index.html is replaced;
previous assets are retained for already-open tabs. This also preserves the output
path expected by the web Dockerfile. dev/publish-preview.ps1 can republish a completed
staging build manually. The start command refuses to silently choose a different port.

## Source history

The original repository is configured as upstream. The fork at
https://github.com/champion19007/plane is configured as origin. The feature changes are
local on codex/plane-timesheets and have not been pushed to GitHub.

## Branding

Product copy, logos, page titles, manifests, mail subjects and starter fixtures use
Qwertyqas. Upstream copyright/license notices and internal module/database identifiers
remain intact. The inherited vendor checkout is replaced with a preview notice.
Set VITE_TERMS_URL and VITE_PRIVACY_URL at build time to show this deployment's legal
links. SMTP and EMAIL_FROM must be configured before sending customer email.

## Targeted local checks

With the preview running, run:

```powershell
node --experimental-strip-types --test dev/tests/local-clock.test.mjs dev/tests/preview-routes.test.mjs
```

This checks timezone/date boundaries and preview root, deep links and JavaScript delivery.
The global path-to-regexp override is scoped to its legacy version range, allowing
serve-handler's supported 3.x dependency to work.

## Portfolio, measured goals and costs

Workspace **Portfolio** summarizes only joined projects with active member/admin
access. Project admins see project time totals; members see their own logged time.
Open assignments use the same project scope. Both views support search/pagination
and use the device timezone for overdue-date boundaries.

Measured key results appear inside each goal. **Budget & costs** appears only for
project administrators and supports effective-date rates, expenses, date filtering
and explicit reporting of time without a rate. The full local API integration suite
contains 102 tests across time tracking, planning, pages, boards, metrics, costs and
portfolio. The matching test files are in apps/api/plane/tests/contract/app.

## Agile planning

Project navigation now includes **Agile planning**. It reuses existing work items
and cycles for backlog/sprint allocation, epics, taskboards, swimlanes, discipline
estimates, blocked reasons, requirement flags, severity and custom properties.
Project administrators configure lanes, disciplines, property schemas and WIP limits.
Members can refine shared work; guests/inactive memberships cannot use these endpoints.
The full comparison and implementation limits are in TAIGA_PARITY.md.

Apply migrations `0128_agile_planning` and `0129_agile_history`. The isolated API
test file is `plane/tests/contract/app/test_agile.py`. It covers validation, stale
writes, allocation/history, votes, cross-project epic visibility and filtered export.

The preview publisher retains older hashed assets. It first tries to rename the
staged HTML entry with bounded retries. Windows readers that persistently deny
replacement can use a copy fallback that overwrites the small HTML file without
deleting it or stopping the server. This fallback is not an atomic rename. The
publisher prints which path it used. Linux/Docker normally use the rename path.
Run `node --test dev/tests/preview-publication.test.mjs` to verify the retry policy.
