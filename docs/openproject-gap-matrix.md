# OpenProject feature gap matrix

Audit date: 2026-11-04. This lists OpenProject features that Qwertyqas **does not have**, or
has only partly. It is an inventory, not a parity claim.

**Reference:** OpenProject [`v17.9.6`](https://github.com/opf/openproject/tree/v17.9.6)
(`db9e205`, GPL-3.0; Ruby on Rails and Angular), read-only and kept outside this repository.
Behaviour is re-implemented in TypeScript for the Cloudflare edge stack. No OpenProject code,
UI text, icons or branding are copied. The "OP ref" column gives the model, service or module
studied, under `app/` or `modules/`.

**Where features go:**

- AGENTS.md rule 1: new features are built in `apps/edge` only, never in Django.
- They are scheduled after edge Phases 1–3, through the sync engine (operation log, permission
  checks inside the workspace Durable Object), alongside the Taiga work
  ([taiga-parity-matrix.md](taiga-parity-matrix.md)).
- Nothing here is built until you have approved a priority order.

**Cost column:**

- **free**: fits the free plan as ordinary Durable Object work.
- **alarm**: runs from Durable Object alarms or cron, never per request.
- **client**: computed in the browser, so it costs no server CPU.
- **email**: uses the Resend quota of 100 emails a day.

## Already in Qwertyqas (not gaps)

Work packages (work items with types, statuses and custom fields), parent/child, relations
(blocks, relates, duplicates, start/finish before/after), Gantt timeline, boards, calendar
layout, backlogs/sprints/taskboard (agile), time tracking and timesheets, costs and budgets,
wiki (Pages), notifications and watchers, mentions, emoji reactions, webhooks, GitHub and GitLab
links, API tokens, OAuth sign-in (Google, GitHub, GitLab, Gitea), favourites, saved views,
CSV/XLSX export, activity history, attachments, archived projects, project templates
(agile planning packs), Home and "Your work".

## Gaps

|   # | Feature                                                                                                                                | OP ref                                                                                | Qwertyqas today                                    | Value                | Cost         | Notes                                                                                     |
| --: | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------- | ------------ | ----------------------------------------------------------------------------------------- |
|   1 | **Working-day calendar**: work week and non-working days, with durations in working days                                               | `models/non_working_day.rb`, `models/day.rb`                                          | missing                                            | high                 | free         | Needed by #2 and #3                                                                       |
|   2 | **Automatic scheduling**: a successor moves when its predecessor's dates change; parent dates come from children; manual mode per item | `services/work_packages/schedule_dependency`, `models/work_packages/derived_dates.rb` | relations exist, nothing moves                     | high                 | free         | Runs inside the workspace DO as part of the operation that changes a date                 |
|   3 | **Lag on precedes/follows relations** (in working days)                                                                                | `models/relation.rb` `lag`                                                            | missing                                            | high                 | free         | Needed by #2                                                                              |
|   4 | **Progress tracking**: work, remaining work, % complete; status-based or work-based; totals rolled up the hierarchy                    | `models/work_package.rb` (`estimated_hours`, `remaining_hours`, derived progress)     | missing; only points estimates                     | high                 | free         |                                                                                           |
|   5 | **Baselines**: compare current items with any past date (what changed, added, removed)                                                 | `models/timestamp.rb`, baseline queries                                               | missing                                            | high                 | free / alarm | Almost free with the edge operation log: rebuild state at time _t_ from snapshot plus log |
|   6 | **Reminders**: a personal reminder on an item at a chosen time, with a note                                                            | `models/reminder.rb`, `reminder_notification.rb`                                      | missing                                            | medium               | alarm        | One DO alarm per workspace; in-app first, email optional                                  |
|   7 | **Date alerts**: start date near, due date near, overdue                                                                               | notification settings (`date_alerts`)                                                 | missing                                            | medium               | alarm        | A nightly alarm per workspace                                                             |
|   8 | **Meetings**: agenda items linked to work items, outcomes and minutes, participants, recurring series, iCal invite                     | `modules/meeting`                                                                     | partial: a "Meeting board" template only           | medium               | free / email |                                                                                           |
|   9 | **Team planner**: assignees × days or weeks; drag to schedule                                                                          | `modules/team_planner`                                                                | missing                                            | medium               | client       | A view over existing data                                                                 |
|  10 | **Resource capacity**: per-member weekly capacity and allocation versus planned work                                                   | `modules/resource_management`                                                         | missing; Portfolio counts risks only               | medium               | client       |                                                                                           |
|  11 | **Custom actions**: admin-defined one-click buttons that set several fields, with conditions                                           | `models/custom_action.rb`                                                             | missing                                            | medium               | free         | Each click is one batched operation                                                       |
|  12 | **Share an item with outside users** (view, comment or edit)                                                                           | work package shares                                                                   | missing; Plane "publish" makes whole boards public | medium               | free         | Shares a design with Taiga row 10 (public and anonymous access)                           |
|  13 | **Project attributes**: custom fields on projects, in sections                                                                         | `models/project_custom_field*.rb`                                                     | missing                                            | medium               | free         |                                                                                           |
|  14 | **Project status** (on track, at risk, off track) and project lists filtered by attributes                                             | `models/project_query.rb`, project status                                             | missing; Portfolio has risk counts                 | medium               | free         |                                                                                           |
|  15 | **Subprojects** (project hierarchy)                                                                                                    | `models/projects/hierarchy.rb`                                                        | missing                                            | low                  | free         |                                                                                           |
|  16 | **Placeholder users**: plan with unnamed roles, replace with real people later                                                         | `models/placeholder_user.rb`                                                          | missing                                            | low                  | free         |                                                                                           |
|  17 | **User groups**: add a group to projects, with roles inherited by its members                                                          | `models/group.rb`, `services/groups/*`                                                | missing                                            | medium               | free         |                                                                                           |
|  18 | **Workflows per role**: which status changes each role may make                                                                        | `models/workflow` and role permissions                                                | partial: workflows per classification only         | medium               | free         | Combine with Taiga row 64 (full role permissions)                                         |
|  19 | **Attribute help texts**: admin-written help for any field                                                                             | `models/attribute_help_text.rb`                                                       | missing                                            | low                  | free         |                                                                                           |
|  20 | **Internal comments**: comments visible only to a chosen role                                                                          | `models/journal.rb` (restricted)                                                      | missing                                            | medium               | free         |                                                                                           |
|  21 | **Work item PDF export**, single or list, and Gantt PDF                                                                                | work package PDF export                                                               | missing; Pages PDF only (`apps/live`)              | medium               | client       | Generate in the browser: no server cost                                                   |
|  22 | **iCalendar feed** of due dates and meetings, by secret URL                                                                            | calendar iCal subscriptions                                                           | missing                                            | medium               | alarm        | Feed rebuilt into R2 by alarm, never per request                                          |
|  23 | **Incoming email creates work items or comments**                                                                                      | `services/incoming_emails`                                                            | missing                                            | medium               | free         | Cloudflare Email Routing to an Email Worker (free tier)                                   |
|  24 | **Two-factor sign-in** (TOTP, passkeys)                                                                                                | `modules/two_factor_authentication`                                                   | missing in Django and edge                         | high (security)      | free         | TOTP with WebCrypto; passkeys need WebAuthn verification code                             |
|  25 | **Admin announcement banner**                                                                                                          | `models/announcement.rb`                                                              | missing                                            | low                  | free         |                                                                                           |
|  26 | **News** (project news posts with comments)                                                                                            | `models/news.rb`                                                                      | missing                                            | low                  | free         | Overlaps with Pages; suggest skipping                                                     |
|  27 | **Forums** (threaded message boards)                                                                                                   | `models/forum.rb`, `message.rb`                                                       | missing                                            | low                  | free         | Overlaps with comments and Pages; suggest skipping                                        |
|  28 | **Documents** (categorised file collections)                                                                                           | `modules/documents`                                                                   | partial: Pages and attachments                     | low                  | free         | Suggest skipping                                                                          |
|  29 | **Versions and roadmap view** (shared versions, roadmap page)                                                                          | `models/version.rb`, roadmap                                                          | partial: modules and cycles                        | low                  | free         |                                                                                           |
|  30 | **Cost reports** (pivot by user, type, period)                                                                                         | `modules/reporting`                                                                   | partial: budget and cost reports                   | low                  | client       |                                                                                           |
|  31 | **MCP server** for AI assistants (read and write work items)                                                                           | `models/mcp_configuration.rb`                                                         | missing                                            | low                  | free         | A Worker could serve MCP using existing tokens                                            |
|  32 | **LDAP, SAML, OIDC sign-in; SCIM provisioning**                                                                                        | `modules/ldap_*`, `auth_saml`, `openid_connect`, `models/scim_client.rb`              | OAuth providers only                               | low for a solo setup | free         | Heavy to maintain; suggest skipping until needed                                          |
|  33 | **External file storages** (Nextcloud, OneDrive/SharePoint)                                                                            | `modules/storages`                                                                    | missing                                            | low                  | free         | Suggest skipping                                                                          |
|  34 | **Repository browser** (Git/SVN changesets)                                                                                            | `models/repository.rb`, `changeset.rb`                                                | missing                                            | low                  | —            | Suggest skipping; provider links already exist                                            |
|  35 | **BIM/BCF** (IFC model viewer)                                                                                                         | `modules/bim`                                                                         | missing                                            | out of scope         | —            | Skip                                                                                      |

## Suggested order, for your approval

Smallest first, each in its own branch and pull request, after edge Phases 1–3:

1. Attribute help texts (19), admin banner (25), placeholder users (16), internal comments (20).
2. Working-day calendar (1), then lag (3), then automatic scheduling (2). These three come as
   one feature family.
3. Progress tracking (4), then baselines (5).
4. Reminders (6) and date alerts (7). These share one per-workspace alarm.
5. Two-factor sign-in (24). TOTP first, passkeys later.
6. Custom actions (11), workflows per role (18), user groups (17).
7. Project attributes and status (13, 14), subprojects (15).
8. Team planner (9) and resource capacity (10).
9. Meetings (8), with iCal feed (22) and incoming email (23).
10. Item sharing (12), PDF export (21), MCP server (31).

Skipped unless you ask: 26–28 and 32–35.
