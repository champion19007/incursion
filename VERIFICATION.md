# Verification record

Base: Plane v1.4.3, 37a15d99231042b3ff5a4401fed479fdbec9effe.
Feature: project time entries and weekly timesheets.

| Check                                       | Result | Evidence                                                                                                                                                                                                                                             |
| ------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API behavior                                | PASS   | 16 tests passed in the isolated PostgreSQL test stack, covering CRUD, totals, week boundaries, local midnight, invalid timezones, future dates, membership, ownership and cross-project access. Final run: 349.52 seconds.                           |
| Migration consistency                       | PASS   | Django makemigrations --check --dry-run reported No changes detected.                                                                                                                                                                                |
| Django system check                         | PASS   | System check identified no issues (0 silenced).                                                                                                                                                                                                      |
| Python lint                                 | PASS   | Ruff reported All checks passed for the six new backend files.                                                                                                                                                                                       |
| Python format                               | PASS   | Ruff reported 6 files already formatted.                                                                                                                                                                                                             |
| Web TypeScript                              | PASS   | Both the initial Turbo check and the final web check:types command exited 0.                                                                                                                                                                         |
| New frontend lint                           | PASS   | OxLint reported 0 warnings and 0 errors for the five new component/service files. The broader changed-file check has five pre-existing sidebar warnings and no errors.                                                                               |
| Frontend HTTP                               | PASS   | GET/HEAD of http://127.0.0.1:3000/ returned HTTP 200. This proves delivery, not visual correctness.                                                                                                                                                  |
| Collaboration server                        | PASS   | Server logged Redis ready and Express listening on port 3100.                                                                                                                                                                                        |
| Initial application migration               | PASS   | The full migration runner exited 0. PostgreSQL records include db.0123_time_entry after the complete upstream chain.                                                                                                                                 |
| Real HTTP sign-in and time-entry smoke test | PASS   | dev/smoke-local.ps1 exited 0 after real sign-in, create, update, weekly aggregation, administrator project totals, delete, and restored total.                                                                                                       |
| Blank-page regression                       | PASS   | Reloaded http://localhost:3000/ in the in-app browser after the final source edits, waited for the Email textbox, and confirmed the sign-in form and Continue button render. Screenshot: dev/screenshots/sign-in-fixed.jpg.                          |
| Time-tracking browser walkthrough           | PASS   | In the production preview, created a 5-minute entry, edited it to 7 minutes, verified daily and weekly totals, then deleted it and confirmed 0 minutes. Tested week navigation by mouse and Enter, administrator project scope, and the empty state. |
| Responsive timesheet                        | PASS   | At a 390px viewport, document width stayed 390px. Inspected the saved phone-width screenshot; controls and day totals reflow without horizontal overflow.                                                                                            |

These are targeted checks of the local application. A full product audit, all roles,
light-theme walkthrough, email delivery and public hosting have not been verified.

## Blank-page fix

Aligned @react-router/dev with the other router packages at 7.18.1, made the initial
loading markup independent of the resolved browser theme, loaded the startup wrappers
together, and provided a Suspense loading screen. Client hydration now waits for document
parsing so recovery cannot remove the router's trailing streamed-data scripts too early.
The in-app browser injects an extra root element; React 18 still reports a recoverable
hydration warning for it, but the application now reaches the sign-in form on reload.

Scoped UI gate: R-27 PASS, the startup fallback shows an accessible loading status;
R-35 PASS, a fresh browser reload reaches the real sign-in form. The existing Plane
layout and theme tokens are retained, with reduced-motion support on the loader.
The final web check:types exited 0 after the startup edits. OxLint reported 0 errors
and three existing font side-effect import warnings across the four changed files.

## API test command

```powershell
docker compose -p plane-tests -f docker-compose-test.yml -f docker-compose.product-test.yml run --rm api-tests pytest plane/tests/contract/app/test_time_entries.py
```

The upstream pytest configuration uses --nomigrations for the behavioral suite. Migration
consistency is checked separately, and the real local database runs the full migration chain.

## Review scope

The feature retains Plane's users, memberships, projects, work items and API authentication.
New data is stored in PostgreSQL time_entries, with an integer duration constraint. The
interface uses SWR for data requests and the existing project navigation and style tokens.
No code from the other five products was copied into this implementation.

The local demo scripts use generated credentials in ignored dev/.env.local and labelled
demo records. The HTTP smoke script removes its temporary time entry after verification.
New feature labels are English in this first milestone. GitHub contains only the forked
upstream code until the local feature branch is reviewed and pushed.

## Qwertyqas fixes, 2 November 2026

Renamed visible product copy, shared wordmarks, favicons, manifests, email subjects,
and starter fixtures. Preserved upstream legal notices and internal API/database/module
identifiers. Removed inherited customer-logo claims and replaced the vendor checkout
with an honest Community preview notice. Existing default bot, welcome item and cycle
names in the local starter workspace were also renamed.

The home clock now uses the device timezone for its date, time and greeting, updates
every second, and refreshes on focus. Time-entry requests send a validated IANA timezone;
the API uses it for both the current week and future-date validation. Regression tests
freeze Sunday UTC at a time that is already Monday in India.

Reproduced the preview crash, TypeError: pathToRegExp.compile is not a function. Scoped
the global legacy dependency override so serve-handler resolves its declared 3.x API.
Six Node checks passed for local-clock boundaries and actual preview root/deep-link/
JavaScript delivery. Ruff passed for the four Python files changed for startup and
timezone behavior. The selected clock/brand React files had zero OxLint errors.
The final production build and web TypeScript check both passed after the timezone
change. Total targeted automated checks: 16 API tests and 6 Node tests, all passing.
In the final browser build, logged 1 minute dated 2 November while the server was still
on 1 November UTC; Monday's total showed 1 minute in the 2–8 November week. Evidence:
dev/screenshots/time-entry-after-midnight.jpg. Temporary entries were removed after testing.

Added backend health checks and migration ordering. The local API initializes Django
once, avoiding repeated startup imports on Windows. The stable preview is available via
start-local.ps1 -SkipInstall -Stable; the backend remains a local development service.
The inherited sign-in/sign-up titles and quickstart workspace-settings link were fixed.

Scoped UI gate: R-26 PASS, the tested navigation and time-entry controls perform their
actions; R-27 PASS, tested loading, empty and saved states; R-32 PASS, Enter activates
week navigation; R-35 PASS, recorded create/edit/delete walkthrough and phone-width
layout. Remaining full-product checks are listed above.

## Integration batch: goals, ideas and document templates — 2 November 2026

38 API contract tests passed in the isolated PostgreSQL stack: 17 planning tests,
5 page-creation tests and the 16 existing time-entry tests. Nine Node checks passed
for page-template content/escaping, local-clock boundaries and actual preview
root/deep-link/JavaScript responses. The final production build and web TypeScript
check passed. Targeted OxLint reported zero warnings/errors; Ruff, formatting and
the migration drift check passed. Migration 0124 was applied to the local database.

Browser walkthrough on the running app:

- Created and edited a goal; selected and persisted its 1 December target date.
  The date field now submits its native form value, fixing a lost-date path found
  during this walkthrough.
- Linked CHAMP-3, created a temporary idea in Exploring, linked its goal, and
  converted it to CHAMP-8. The idea moved to Accepted and retained the source link.
- Marked only that temporary work item Done. The goal showed 1 of 2 completed.
- Archived the temporary idea through its editor and verified the Archived column.
- Created a meeting-notes page from the template, verified editable title and body,
  added a verification note, reloaded, and confirmed the note persisted.
- Template creation exposed an inherited Pages API bug: it stored an encoded
  document as a string in a binary field. Creation now uses the existing validated
  document decoder; blank-page creation remains covered by regression tests.
- Verified goal save and view switching with Enter. At 390px, document and planning
  content had clientWidth=scrollWidth=390. Idea columns stacked and text wrapped.
  The temporary viewport override was reset.

Screenshots in dev/screenshots: planning-goals.jpg, planning-idea-board.jpg,
planning-mobile.jpg and document-template.jpg. They show clearly labelled temporary
verification data. Those four created records were soft-deleted after the walkthrough;
the original linked CHAMP-3 was not changed.

UI gate scope: R-26 functional actions, R-27 loading/empty/saved/error states,
R-32 keyboard activation/focus, R-35 narrow-width reflow. Default light/dark palette
calculations gave primary/secondary text contrast above 7:1 on surface-1 and control
boundary contrast above 5:1 using the tertiary-text token. Browser visual inspection
used the current dark theme; a full light-theme walkthrough was not performed.
The inherited in-app-browser recoverable React hydration warning remains outside
this feature batch. There is no claim of a clean full-product/security audit.

FEATURE_INTEGRATION.md records the reference sources, existing capabilities, current
additions and remaining gaps. The complete six-product capability combination,
public production deployment, billing and native offline clients remain unfinished.

## Structured boards and canvases — 2 November 2026

17 additional board API contract tests passed. The production build, web TypeScript,
targeted lint/format and Ruff checks passed; migration 0125 was applied locally.
The running browser created a risk board from its template, added a numeric property,
and saved a card with choice/text/date/number values. The same values appeared in
board and table views. Conversion created CHAMP-9 and retained the risk card.
Archive disabled new cards; restore enabled editing again. Grouping by likelihood
put the card in High. At 390px, clientWidth=scrollWidth=390; the override was reset.
Keyboard activation was exercised on property creation and card navigation.
Screenshots: boards-table.jpg, boards-risk-card.jpg and boards-mobile.jpg.
The board, card and work item from this test were soft-deleted afterwards.

The local server now serves a published preview directory, retaining previous hashed
assets while a new bundle builds. Two real HTTP preview-delivery checks passed after
that change. No public deployment was made.

## Measured goals and project costs — 2 November 2026

18 key-result and 21 cost API contract tests passed, adding to the previous 55 API
checks. Eleven Node checks now pass, including exact money/rate text formatting.
Build, TypeScript and targeted lint passed; migrations 0126 and 0127 were applied.

Browser: created a measured goal with baseline 10, target 50 and current 20; progress
was 25%. Updating current to 40 produced 75%. Inline confirmed deletion removed it.
Created 30 minutes of labelled temporary time. Before adding a rate, the cost report
disclosed 30 unpriced minutes. INR 100/hour produced INR 50 labor; an INR 12.34 expense
produced INR 62.34 total and INR 937.66 remaining against the INR 1,000 plan. Editing
the expense to 15.50 recalculated total to 65.50. Date filtering excluded those records;
All dates cleared the input and restored the full range. Expense/rate removal worked;
removing the rate restored the unpriced-time notice. Budget content reflowed at 390px
with clientWidth=scrollWidth; viewport override reset. Screenshots: goal-key-results.jpg,
budget-cost-report.jpg and budget-mobile.jpg. Temporary goal, metric, budget, rate,
expense and time records were removed/soft-deleted after verification.

A preview launcher had silently selected another port while the original server kept
serving build/client. Builds now target build-staging, publish assets into build/client
and atomically replace index.html, keeping the original server and old client assets
available. The start script refuses automatic port switching. HTTP route/client-entry
checks passed while the staging build was in progress. Docker still copies build/client.

## Portfolio and final regression — 2 November 2026

The complete integration run passed 102 API tests in 253.12 seconds, including eight
portfolio checks and the time-scope privacy regression. Queries avoid multiplying
counts across relationships, exclude unjoined/inactive/archived projects, respect
personal/admin timesheet access, and use device-local overdue boundaries. Open
assignments use the same project scope and count shared work once per assignee.
The Lean canvas was added as the seventh structured board template.

The offline frozen-lockfile install passed without dependency changes. Final web
TypeScript/build checks passed with publication from staging. Browser checks verified
the existing project's 1 of 7 completed work items, zero remaining test time/risks/goals,
empty open-assignment state, search and filtered-empty state. Final portfolio evidence
is in dev/screenshots/portfolio.jpg and dev/screenshots/portfolio-mobile.jpg.

## Taiga workflow integration, 2 November 2026

Reviewed the actual Taiga backend models/services at commit
830978962987b0de8856f5bb6344ba06399dc1aa and the frontend repository overview.
TAIGA_PARITY.md maps added capabilities, existing equivalents and remaining gaps.
No Taiga service, database or source file is embedded in this application.

The combined integration regression passed **139 tests** in 743.89 seconds. After
the final cross-project and filter changes, the Agile suite passed **40 tests** in
190.15 seconds. The final run covers permissions, foreign-project objects, custom
property validation, zero/unknown estimates, stale writes, parent promotion,
cross-project epic visibility/history redaction, votes, deterministic ordering,
cycle allocation and activity, CSV filtering/formula protection, and default
visibility of blocked work. The two suites overlap; their counts are not additive.

All **19 JavaScript checks** passed: clock/timezone behavior, document templates,
money formatting, preview routes/client assets, nested validation messages and
bounded preview-publication retries/fallback. Python Ruff passed. Targeted OxLint
found zero errors and ten warnings (navigation shadowing/sort, nested error helper
scope and intentional sequential file operations). Oxfmt checks passed. Final web
TypeScript and production build/publication passed, all 11 Turbo build tasks.
Model drift check: No changes detected. Frozen offline dependency installation
passed without a dependency change.

The initial API run caught nullable-join row locking and skipped URL validators;
both were fixed. Browser verification caught a missing optional boolean filter
being interpreted as false by the query serializer. Unfiltered backlog and export
now retain blocked work, with a regression test for explicit true/false as well.

Browser checks used four labelled temporary work items and one labelled agile
configuration. Bulk creation produced two stories and an epic; adding a task kept
its native parent relationship. Saved severity, swimlane, blocked reason, requirement
flag, zero/3.5 discipline estimates, decimal score, date, checkbox and choice values
survived reload. Linking the story to the epic produced live progress. Completing
only the temporary story through the native detail screen changed its epic to
1 of 1 completed. Bulk cycle allocation moved that story and its direct task into
the existing cycle and appeared in native work-item detail/activity.

Kanban rendered real swimlane/state groups and project-wide WIP warnings. Taskboard
rendered the task beneath its story. Native detail exposed agile change history and
votes; voting changed 0 to 1 and removing the vote restored 0. Export downloaded a
CSV with the four matching records and all configured discipline/custom columns.
Its values were inspected in the actual Downloads file, then copied to
dev/qwertyqas-agile-verification.csv as evidence.

Keyboard Tab reached the Sprint overview button and Enter activated it. At 390px,
clientWidth and scrollWidth were both 390; the temporary viewport was reset. For
the default dark theme, measured text contrast was 14.64:1 on the surface and
13.20:1 on the active control; normal/active control boundaries were 8.72:1/4.84:1.
This turn's live theme walkthrough covered dark mode; light-mode interaction was
not repeated. The in-app browser still reported the pre-existing recoverable React
hydration warnings on full reload; the new screens rendered after client recovery.

The Windows publisher encountered a persistent read lock on index.html. It now
tries bounded replacement retries, then a Windows-only file-copy fallback. The
final production build used that fallback successfully while the original preview
server remained running. Copy fallback is not an atomic rename. Hashed assets from
older clients remain available. The temporary server-unavailable view now offers
a Retry connection action instead of the upstream vendor's support address.

Cleanup used exact project/object IDs and verified labels before soft deletion:
four work items, four agile metadata rows, one change record, two cycle links,
three temporary native activities and the one temporary configuration. Original
work-item states/order were retained. The project returned to seven current items;
cycle totals returned to 0 of 3 and 1 of 4 completed. Test services were stopped;
local application services remain running. Changes are local and uncommitted.

Screenshots in dev/screenshots: agile-story-properties.jpg, agile-blocked-work.jpg,
agile-swimlanes.jpg, agile-taskboard.jpg, agile-epic-progress.jpg,
agile-history-vote.jpg, agile-sprint-overview.jpg and agile-mobile.jpg. The last two
show the restored user data; other screenshots show the labelled verification data.
Public hosting/billing and exact remaining Taiga parity are not claimed complete.

# Taiga workbench revision — 3 November 2026

- Fresh-schema API regression: **172 passed**, 194.96 seconds, two isolated test
  workers. Log: `dev/agile-workbench-regression-final.log`. An earlier reused test
  database lacked the issue_type column; the clean run used `--create-db` because
  this repository's pytest defaults combine `--nomigrations` and `--reuse-db`.
- Live-editor permission tests: **5 passed**, including revocation on an existing
  editable connection. Log: `dev/agile-live-tests-final.log`.
- Web and live builds: **14 tasks passed**. Web and live TypeScript checks passed.
  A missing installed @types/ws declaration was restored from the pinned 8.18.1
  package. No dependency version was changed.
- Targeted lint: zero errors, five warnings (CSS side-effect imports, library
  Boolean typing, and two display-list index keys).
- Migration consistency: no changes detected; local migrations through 0133 applied.
- Browser: created two labelled temporary stories, verified a keyboard state/lane
  move and a real drag into Delivery, then soft-deleted those exact records and their
  temporary configuration. Recomputed today's observations from the original data.
- No outbound Slack messages were sent; delivery tests mocked the HTTP transport.
- Final visual pass retained Taiga's layout and restored Qwertyqas's existing font
  and theme as requested. Computed planning and site fonts both resolve to Inter
  Variable. Desktop canvas/viewport widths match at 1191px; phone widths match at
  390px. Screenshots: `dev/screenshots/agile-site-theme.png` and
  `dev/screenshots/agile-site-theme-mobile.png`. Final theme build: 11/11 tasks pass.
  Current coverage and remaining limitations are in TAIGA_WORKBENCH.md.
