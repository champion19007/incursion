# Taiga coverage and UI review

Reviewed 2026-11-03. This is a feature-family inventory, not a certification of
complete Taiga compatibility. Reference checkouts: backend
`830978962987b0de8856f5bb6344ba06399dc1aa`, frontend
`da8afa50b2a59c3aaec78854c0ae8145a16e6cd8`.

| Area                                            | Current implementation                                                                                      | Remaining differences / limits                                                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Scrum backlog                                   | Native work items, classification filters, bulk creation, independent backlog order                         | Not every Taiga interaction or saved-filter behavior has a verified equivalent.                                                       |
| Sprint planning and taskboard                   | Native cycles, story/task allocation, taskboard grouping, sprint order and completion                       | Native cycle behavior is retained; exact Taiga sprint lifecycle parity is not established.                                            |
| Kanban                                          | Drag/drop and keyboard moves, ordering, swimlanes, density, WIP counts/limits                               | Classification workflows apply to the added board, not every native workflow surface.                                                 |
| Stories, tasks, issues, epics                   | Native records plus typed Agile metadata, cross-project epic links limited by membership                    | Existing five priorities remain; arbitrary Taiga priority scales are not reproduced.                                                  |
| Estimates and properties                        | Discipline points, custom fields, severity/type choices, flags, due dates                                   | Fields and choices follow the validated Qwertyqas schema and bounds.                                                                  |
| Wiki                                            | Native Pages, wiki slugs, private/locked-page rules, collaborative editing policy                           | Taiga Markdown imports as text. Exact editor/Markdown parity is not established.                                                      |
| Comments, history, votes, watchers, attachments | Added vote/history flows plus existing native work-item facilities                                          | Planning packs do not preserve all personal subscriptions, actor history or binary files.                                             |
| Reports and activity                            | Observed burndown, current velocity, scope forecast, project activity                                       | Earlier history is not synthesized; forecasts are projections using current scope.                                                    |
| Roles and project access                        | Native workspace/project access plus custom member action roles                                             | Arbitrary guest/public/anonymous role schemes are not implemented.                                                                    |
| Imports, exports, templates, transfers          | Validated JSON preview/apply, Taiga import, planning packs, templates, same-workspace admin transfers       | Not a lossless account backup. Binary attachments and external epic links are excluded from packs. Logged-time items cannot transfer. |
| Provider connections                            | Signed inbound GitHub/GitLab/Bitbucket events, Slack queue and bounded retries                              | Not a full synchronization platform; all Taiga commit commands/provider behaviors are not implemented or verified.                    |
| Notifications, team/account administration      | Existing native application facilities                                                                      | A separate end-to-end equivalence review against all Taiga notification/settings behaviors has not been completed.                    |
| Localization and accessibility                  | Native application theme/font, keyboard board alternatives, dialog focus/close behavior, responsive layouts | Added Agile labels are currently English. No full multilingual or accessibility conformance audit has been completed.                 |

## UI work completed

The added project tools use the current site's Inter font, semantic colors and
light/dark appearance. Their persistent native headers restore sidebar access.
Agile views appear directly under Agile planning in the project sidebar; URL state
supports refresh and Back. Tabbed navigation retains an Agile view selector.

Budget/cost reports, Boards/canvases, Goals/ideas, time-entry editing and Portfolio
received navigation, tabs and dialog improvements. Board settings no longer occupy
the main board. This is not a redesign or exhaustive usability review of every
native screen in the application.

Browser journeys and screenshots are recorded in
`dev/FEATURE_NAVIGATION_VERIFICATION.md`. Existing initial-preview React hydration
messages remain a separate issue. See `TAIGA_WORKBENCH.md` for implementation limits.

## Architecture

The Taiga-inspired logic was implemented within the existing application. There
is one React/TypeScript frontend, one Django application and one PostgreSQL data
model with added project-scoped tables. Taiga services/databases are not embedded.
Native work items and Pages remain the source records.

```mermaid
flowchart LR
  UI[React browser app] -->|Session| API[Django app API]
  Client[API client] -->|API key| V1[Django v1 API]
  API --> Policy[Membership and action policy]
  V1 --> Policy
  Policy --> DB[(PostgreSQL)]
  API --> Queue[RabbitMQ / Celery]
  Queue --> Worker[Background workers]
  Worker --> DB
  Worker --> Slack[Configured Slack webhook]
  Provider[Provider webhook] -->|Signature and repository checks| API
  API --> S3[Object storage]
  UI --> Live[Collaborative editor server]
  Live -->|Page policy checks| API
  Live --> Redis[(Redis / Valkey)]
```

Transactions, project locks, version conflicts and scoped serializers are used in
the added flows. These are useful design controls, not proof of failure-free or
leak-free operation. The security review and remaining release work are recorded
in `dev/SECURITY_ARCHITECTURE_REVIEW.md`.
