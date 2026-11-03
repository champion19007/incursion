# Planning workbench

The Taiga reference was reviewed in the backend checkout at
`830978962987b0de8856f5bb6344ba06399dc1aa` and frontend checkout at
`da8afa50b2a59c3aaec78854c0ae8145a16e6cd8`. The implementation uses the existing
Qwertyqas React/TypeScript, Django and PostgreSQL application and native work items.
Design observations and decisions are in DESIGN.md.

The feature-family coverage review is in TAIGA_PARITY_REVIEW.md. Security fixes,
test evidence and outstanding release work are in dev/SECURITY_ARCHITECTURE_REVIEW.md.
Neither document claims complete Taiga parity or production security certification.

## Added in this revision

- Compact backlog rows, a sprint planning rail, contextual actions, focused editing
  dialogs, aligned Kanban columns, collapsible swimlanes, comfortable/compact density,
  taskboard grouping and internal horizontal scrolling on small screens.
- Drag/drop state, lane and card-order changes, plus keyboard-operable move forms
  and ordering actions. Moving and ordering a card together is atomic. Stale state
  or metadata versions return 409 rather than overwriting another editor's changes.
- Independent backlog, sprint and Kanban ordering without changing native view ranks.
- Archive browsing and restoration of the original work-item record.
- Custom issue types, additional severity choices, rich-text custom properties,
  per-classification planning-board workflows and the Iocaine pressure flag.
- Discipline-point reports, observed daily burndown data, sprint completion/velocity,
  a scope forecast and project activity. Tasks and epics do not inflate story-point
  totals. Pressure flags include child tasks. Snapshots use the project timezone.
- Custom member action roles enforced on project-scoped app and API routes.
  Membership controls viewing; administrator privileges remain with native admins.
  Collaborative wiki editing checks page permissions at connection time and before
  accepting messages from editable connections.
- Wiki navigation and bookmarkable addresses backed by native collaborative Pages.
  Private and locked page rules are preserved.
- Administrator-only JSON import previews, Taiga export import, Qwertyqas planning
  packs and reusable project templates. Imports validate references and schemas
  before applying and commit atomically. Repeat data imports are rejected.
- Administrator-only transfer between joined projects in the same workspace.
  Descendants, comments and attachments retain their records; new references are
  assigned. Sprint/module/source planning links are removed. Logged-time work stays
  in its accounting project.
- Signed GitHub, GitLab and Bitbucket issue/comment/commit webhook adapters with
  repository checks and replay protection. Slack receives creation/state events
  through an incoming webhook, using a persistent queue and bounded retry attempts.
  No provider connection is activated by installing this feature.

## Operation

Migrations 0130–0133 add configuration, ranks, observations, roles, integrations,
delivery records and issue types. Apply migrations before restarting API, worker
and beat services. Daily observations run at 23:50 UTC, recording each project's
local date. Slack retries run every 15 minutes, up to five attempts.

The localhost preview serves the previous build while a replacement is built.
On Windows the publisher retries locked entry-file replacement and uses its
documented copy fallback when a reader prevents rename.

## Limits that remain

This revision does not establish complete Taiga parity. Native priorities still use
the existing five-value scale. Classification workflow restrictions govern the new
planning board rather than replacing every native work-item workflow. New agile
screens currently use English labels and require active member/admin access;
anonymous planning and arbitrary guest/public role schemes are not implemented.

Planning packs support up to 5,000 current work items and 10 MB JSON. They exclude
binary attachments, personal votes/watchers, historical actor identities,
credentials and external epic links. Taiga Markdown is retained as text. Custom
priority values that cannot map to native priorities are retained in descriptions.
This is not a lossless full-account or binary Taiga backup/restore facility.

Provider adapters handle inbound events; they do not implement full bidirectional
OAuth synchronization or every Taiga commit command. Live providers need a reachable
receiver and provider configuration. Local verification must mock outbound Slack
requests rather than send messages to a real channel.

Historical burndown is available only from real observations. Earlier history is
not synthesized. Velocity uses current allocation and estimates, and forecasts are
labelled projections rather than promised delivery dates.
