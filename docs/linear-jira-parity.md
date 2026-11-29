# Linear, Jira and Shortcut parity

Date: 2026-11-27. Built from the owner's screenshots, every one read in full: Linear (168 screens,
`Pictures/linear`) and Jira, Atlassian Home, Goals and Loom (456 screens, `Pictures/atlassian`). Each
row was then checked against this repository's code. This is an inventory and a plan, **not** a parity
claim.

**Status values:** **have**: built and reachable. **partly**: built, with the gap given. **missing**:
not built. **Batch** is the proposed build order; "Owner" means the owner decides something first.

## The idea: one app, three modes

Qwertyqas aims to give the benefits of both apps, and lets a workspace choose how much it sees.
Admins pick a mode in Settings › General. Switching only changes what is shown: nothing is deleted,
and switching back restores it.

|                                   | **Startup** (like Linear)    | **Combined** (default)     | **Enterprise** (like Jira)        |
| --------------------------------- | ---------------------------- | -------------------------- | --------------------------------- |
| Sprints                           | Cycles                       | Cycles and Agile planning  | Agile planning (backlog, sprints) |
| Goals                             | Initiatives                  | Initiatives, Goals & ideas | Initiatives, Goals & ideas        |
| Boards & canvases, Budget & costs | hidden                       | shown                      | shown                             |
| Feel                              | lean sidebar, keyboard first | everything                 | everything, admin pages in reach  |

This also settles finding B6 from the live check (two names for one idea): a Startup or Enterprise
workspace sees one of each.

## Already on par (no work)

Command palette and shortcuts, five work item layouts with grouping, sub-grouping and display
properties, saved views, cycles and sprints, modules (Jira epics), initiatives, intake (Linear triage),
Pages (documents), bulk edit, automation rules with a run log, webhooks, API tokens, an MCP server,
SSO and SCIM, audit log, approved email domains, active sessions, importers (Jira, Asana, Pivotal,
Trello, CSV, GitHub), exports, email digests, guest role, published projects, work item templates,
custom fields on agile items, preferences (font size, home view, open items in peek or page, pointer
cursors, reduce motion, assign to me), themes, stickies, a getting-started checklist, a customisable
sidebar, members CSV export.

## Linear: what it has that Qwertyqas lacks

### Loops (AI automations): `/loops`, Settings › Loops

Linear Loops are agent workflows started by a schedule, a webhook or a workspace change. The gallery
offers ready templates by category (Engineering, Triage, Reporting, Security, Support), for example:
**Autofix bugs** (investigates new bug reports and starts a coding session), **Weekly wrap**
(summarises the week and shares highlights), **Slack Q&A assistant** (hourly, answers in a thread) and
**Feature request report** (groups feature requests weekly by theme). "Ask Linear to build the loop"
writes one from a sentence. Loops spend AI credits, have spend limits, can read chosen repositories,
and trust listed webhook sources.

| Part                                                                                                                                                             | Qwertyqas                                                          | Batch        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------ |
| Trigger → conditions → actions, with a run log                                                                                                                   | **have** (automation rules)                                        | —            |
| An **Automations** page in the sidebar, for every project you are in (our own name and layout, not Linear's)                                                     | **have**                                                           | 1            |
| Scheduled triggers (daily, weekly, at a time in your zone)                                                                                                       | **have**; conditions "past target date" and "no update for N days" | 1            |
| Recipes by category: bugs (triage, fixed alert), chores (due soon, nobody owns it), overdue nudge, stale check, security alerts, close parent, reopen on comment | **have**                                                           | 1            |
| A summary step ("Weekly wrap"): one post for the whole project                                                                                                   | missing: actions run per work item                                 | 2            |
| AI steps: summarise the week, group feature requests, triage a bug                                                                                               | missing; Workers AI is wired                                       | 3            |
| "Describe it and the loop is built for you"                                                                                                                      | missing                                                            | 3            |
| Coding agent sessions (Autofix bugs)                                                                                                                             | missing                                                            | Owner (cost) |

### Other Linear features

|   # | Feature (where in Linear)                                                                                                                                                                                | Qwertyqas                                 | Batch        |
| --: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------ |
|  L1 | Onboarding: profile, invite with **copy invite link**, connect GitHub, connect Slack, updates                                                                                                            | partly: no invite link                    | Owner        |
|  L2 | Welcome issues ("Get familiar", "Set up your teams", "Connect your tools", "Import your data") and a welcome message                                                                                     | partly: getting-started checklist         | 3            |
|  L3 | **Recurring issues** ("Make recurring…" on create)                                                                                                                                                       | missing                                   | 2            |
|  L4 | Filters: AI filter, relations (blocked, blocking, duplicates, recurring), dates (started, completed, triaged, **time in current status**), project properties, external source, content, links, template | partly: core filters only                 | 2            |
|  L5 | Display: ordering by importance, completed issues by period, nested sub-issues, time in status column                                                                                                    | partly                                    | 2            |
|  L6 | **Reviews**: pull requests with checks, diff and merge inside the app                                                                                                                                    | missing; PR links only                    | Owner (cost) |
|  L7 | **Documents** at workspace level: Recent, My documents, Shared with me; document templates                                                                                                               | partly: Pages per project and workspace   | 3            |
|  L8 | **Agent** chat and skills                                                                                                                                                                                | partly: MCP server for outside assistants | Owner (cost) |
|  L9 | Team overview: description, resources, members, connect a channel                                                                                                                                        | missing                                   | 2            |
| L10 | **Pulse**: one feed of project updates, daily or weekly summary                                                                                                                                          | missing                                   | 3            |
| L11 | **Project updates** with health and a reminder schedule; **initiative updates** with schedule                                                                                                            | partly: initiative status only            | 2            |
| L12 | Project statuses, project labels, project templates                                                                                                                                                      | missing                                   | 2            |
| L13 | **Releases**                                                                                                                                                                                             | missing                                   | 3            |
| L14 | **Customer requests**: customers, statuses, tiers, revenue                                                                                                                                               | missing                                   | 3            |
| L15 | **Asks**: requests from Slack or email with templates                                                                                                                                                    | partly: inbound email hook                | 3            |
| L16 | **SLAs** with automation rules                                                                                                                                                                           | missing                                   | 3            |
| L17 | Custom emojis                                                                                                                                                                                            | missing                                   | 3            |
| L18 | Labels table: used in, last applied, groups                                                                                                                                                              | partly                                    | 2            |
| L19 | Members: joined, **last seen**, filter by status                                                                                                                                                         | partly: CSV export done                   | 2            |
| L20 | **Permissions page**: who can invite, create teams, manage labels, templates, loops, API keys, imports                                                                                                   | missing: fixed roles                      | 2            |
| L21 | Security: **invite links**, auth methods on/off, file upload rules, guest limits                                                                                                                         | partly: domains, SSO                      | Owner        |
| L22 | Usage & limits page                                                                                                                                                                                      | partly: admin safety nets only            | 3            |
| L23 | Workspace: fiscal year, welcome message, default home view                                                                                                                                               | partly: home view is per person           | 3            |
| L24 | GitHub: review guides, auto-link on merge, commit keywords, issue sync, **branch name format**                                                                                                           | partly                                    | 2            |
| L25 | Integrations directory by category (agents, AI clients, engineering, CX, design, analytics, security)                                                                                                    | partly: a fixed list                      | 3            |
| L26 | Account: connected accounts (Slack, Google Calendar, Notion), **passkeys**, personal API keys                                                                                                            | partly: API keys, sessions                | 2            |
| L27 | Notifications: priority inbox; channels desktop, mobile, email, Slack                                                                                                                                    | partly: email and in-app                  | 3            |
| L28 | Preferences: display names, **send comments on Enter**, convert emoticons, underline links, disable animated images, code theme, **assign self when moved to started**                                   | partly                                    | 2            |

## Jira and Atlassian: what they have that Qwertyqas lacks

|   # | Feature (where)                                                                                                                                                           | Qwertyqas                            | Batch                 |
| --: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | --------------------- |
|  J1 | Onboarding questions: kind of work, first project name, **work types** (feature, task, story, request), **statuses**                                                      | missing                              | 2                     |
|  J2 | For you: greeting, recent, starred, assigned; "Find a space by teammate"                                                                                                  | partly: Home and Your work           | —                     |
|  J3 | **Space template gallery**: Kanban, Scrum, bug tracking, product roadmap, plus business, service, HR, finance, legal, sales and marketing templates                       | partly: work item templates only     | 2                     |
|  J4 | Customise sidebar (reorder, hide)                                                                                                                                         | **have**                             | —                     |
|  J5 | **Dashboards** with 30 gadgets (assigned to me, activity, sprint burndown, sprint health, pie charts, two-dimensional statistics, calendar) and wallboard                 | partly: Home widgets, Insights       | 3                     |
|  J6 | Automation: 60 triggers (sprint started, version released, SLA breached, PR merged, scheduled), hundreds of actions, Rovo AI templates, usage and audit log with statuses | partly: rules and run log            | 2 (scheduled), 3 (AI) |
|  J7 | Work types, **hierarchy** (epic, story, subtask), work type schemes                                                                                                       | partly: agile classifications        | 3                     |
|  J8 | **Workflows** and workflow schemes; statuses with categories; resolutions                                                                                                 | partly: workflows per classification | 3                     |
|  J9 | Screens and fields: 87 fields, field schemes                                                                                                                              | partly: custom fields on agile items | 3                     |
| J10 | Priorities and priority schemes                                                                                                                                           | partly: fixed priorities             | 3                     |
| J11 | **Time tracking**: estimates, logged work, working hours                                                                                                                  | removed on purpose; a table remains  | Owner                 |
| J12 | Link types (blocks, clones, duplicates, relates)                                                                                                                          | **have** (relations)                 | —                     |
| J13 | Permission schemes, global permissions, **permission helper** ("why can't they see this?")                                                                                | missing: fixed roles                 | 3                     |
| J14 | Work item security levels                                                                                                                                                 | missing                              | 3                     |
| J15 | Notification schemes; **digest notifications** (due or overdue, weekly update)                                                                                            | partly: digests                      | 2                     |
| J16 | **Announcement banner**                                                                                                                                                   | missing                              | 3                     |
| J17 | Look and feel: logo, title, favicon, **brand colours**, date formats                                                                                                      | partly: workspace logo               | 3                     |
| J18 | Back up manager (14 days)                                                                                                                                                 | **have** (nightly exports to R2)     | —                     |
| J19 | Mail handlers: email creates work items or comments                                                                                                                       | partly: inbound hook                 | 3                     |
| J20 | Admin email audit (bounced, blocked)                                                                                                                                      | missing                              | 3                     |
| J21 | **Work item collector**: embed a feedback form on any website                                                                                                             | missing                              | 3                     |
| J22 | Space categories, trash and archive for spaces                                                                                                                            | partly: archive                      | 3                     |
| J23 | Goals (Atlassian Home): key results, **280-character updates on the 8th**, learnings, risks, decisions, followers                                                         | partly: Goals & ideas with metrics   | 2                     |
| J24 | People directory, **teams**, **kudos**, "working with me"                                                                                                                 | missing                              | 3                     |
| J25 | Labs and beta features toggles per workspace                                                                                                                              | missing                              | 3                     |
| J26 | Marketplace of apps                                                                                                                                                       | missing                              | Owner                 |
| J27 | Account: two-step verification, passkeys, link display preferences                                                                                                        | missing                              | 2 (security)          |
| J28 | Loom: async video, meeting recordings                                                                                                                                     | out of scope                         | —                     |

## Shortcut: what it has that Qwertyqas lacks

Built from the owner's Shortcut trial workspace (browsed read-only on 2026-11-27) and two years of its
release notes (January 2024 to November 2026). Statuses come from a code search; take these ideas, not
Shortcut's names, look or wording.

**UI ideas worth borrowing**

- **Settings in three groups:** My account, Workspace settings, Workspace features. Every feature
  page (automations, workflows, WIP limits, SLAs, estimate scale, templates) sits in one list.
- **Automations as plain switches,** grouped by what they act on, beside the rule builder: start or
  finish the epic from its work items, start or finish the parent from its sub-items, create future
  cycles, move unfinished work to the next cycle.
- **Work item dialog with a right column of field tiles:** ID and copy link, team, workflow, state,
  epic, type, requester, owner, estimate (own and sub-items), due date, followers, custom fields,
  labels, created and updated. The main column has the description, sub-items with a 0/8 progress
  count and bulk actions, checklist, relations, links, files, comments, and activity filtered to
  "important changes only".
- **Top bar:** a create button with a "from template" menu, search on `/`, a "What's new" panel and
  an activity panel.
- **My Work:** greeting, my open work, my checklist items, upcoming due dates, and an activity feed
  with All / Comments / Mentions.
- **Reports:** one page of charts under shared filters (dates, teams, owners, epics, labels, types),
  each with "show table" and CSV.
- **Board column header:** count and points, select all, add a work item.

### Hands-on notes (used as a founder, 2026-11-27)

I created a bug, broke it into a sub-item and a checklist, linked a blocker, moved it across the
board, planned a sprint, made an epic with a health update, tied it to an objective, wrote a doc from
a template, bulk-edited, and used the command palette. Then I deleted everything.

What made it feel fast and calm:

1. **One create button that follows you.** It says "Create Story", "Create Iteration", "Create
   Epic", "Create Story in Epic" or "Create Story in Backlog" depending on the page. Once rows are
   selected, it becomes "Edit 1 Story" with Cancel.
2. **Quick add in every column.** "+" in a column header opens a title box in that state. Enter
   creates the item and leaves the box open for the next one. Creating in a started state makes you
   the owner.
3. **One field-tile column everywhere.** Create form, work item, epic, iteration and bulk edit all
   use the same stacked tiles: label on top, value below, click to change. You learn it once.
4. **Progressive disclosure.** A new item shows only Sub-items plus an "Add to story" row
   (Checklist, Relationships, External links, Attach files). Each section appears only once used.
5. **Pickers that read your mind.** Every picker is a titled popover with search, groups ("My
   teams", "Other teams"; "this objective's team's epics" first), recently viewed first, and
   "create new" at the bottom.
6. **Relations as a sentence.** "This story … blocks / is blocked by / duplicates / relates to …".
   The board card then shows a blocked badge and the sub-item count (0/1).
7. **Right-click does the daily moves.** Move to top or bottom, take or drop ownership, move to a
   state, current or next iteration, copy link, ID, title or branch, pin.
8. **Command palette with page commands and customisable keys.** Board density has four levels
   (title only, minimal, standard, jumbo) on `d` then 1–4.
9. **Health in one popover.** On track / at risk / off track / no health, plus an optional comment.
10. **Explain-as-you-go.** Each create form has a short "what is an iteration / epic" note. Empty
    pages explain the page and offer one big action plus "view sample".
11. **Two-step safety.** A top-level story can only be archived; Delete appears after archiving.
    Sub-items and docs ask for confirmation.
12. **Planning on one screen.** Iterations has a side panel of an epic's stories to drag into a
    sprint. The epic page is one long page with jump tabs (overview, docs, dependencies, stories,
    comments, reports) and its own charts.
13. **Status page as a standup.** Owner swimlanes, coloured by type, with CSV export.

|   # | Feature                                                                                             | Qwertyqas                                                                                   | Batch           |
| --: | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------- |
|  S1 | **Card aging**: started cards fade after 1, 2 and 4 weeks without an update                         | missing                                                                                     | 2 (client only) |
|  S2 | WIP limits on the main board, per state                                                             | partly: Agile board only                                                                    | 2               |
|  S3 | **Blocker badge** on cards, with the blocking items listed on hover                                 | partly: hand-typed note on the Agile board                                                  | 2 (client only) |
|  S4 | Dependency graph of blocking relations on epic and cycle pages                                      | missing                                                                                     | 3               |
|  S5 | Sub-items show summed points on the parent                                                          | partly: no roll-up                                                                          | 2 (client only) |
|  S6 | Parent **starts** automatically when a sub-item starts                                              | partly: only "complete" is offered                                                          | 2               |
|  S7 | **Checklists** inside a work item, with @-mentions, and "convert all to sub-items"                  | missing                                                                                     | 2 (one table)   |
|  S8 | Objectives: strategic or tactical, with health and comments                                         | partly: goals and initiatives                                                               | 3               |
|  S9 | Epic (module) health updates, and a roadmap table with a health column                              | partly: initiatives only                                                                    | 3               |
| S10 | Roadmap timeline: points on bars, PNG export                                                        | partly: module Gantt                                                                        | 3               |
| S11 | Reports: cumulative flow, time in state, added/remaining/completed (ARC)                            | missing; velocity, cycle and lead time, created vs completed, burndown and CSV are **have** | 2               |
| S12 | My Work widgets: my open work, upcoming due dates, mentions tab                                     | partly                                                                                      | 2               |
| S13 | Saved views as tabs, "save as", turn off one filter without removing it                             | partly                                                                                      | 3               |
| S14 | Workspace-wide feature switches                                                                     | partly: per project, plus the three modes                                                   | —               |
| S15 | **SLAs** by severity, with warning and breach alerts                                                | missing                                                                                     | 3 (with L16)    |
| S16 | Search operators (`is:archived`, `has:`, `created:`)                                                | missing: plain text search                                                                  | 3               |
| S17 | Right-click on a card: move to top or bottom, next cycle, change state, copy ID, branch or Markdown | partly                                                                                      | 2               |
| S18 | Copy a whole work item as Markdown                                                                  | partly: branch name only                                                                    | 2               |
| S19 | Filter by **next cycle**                                                                            | missing; rollover is **have**                                                               | 2               |
| S20 | Duplicating a work item copies its sub-items                                                        | missing                                                                                     | 2               |
| S21 | Default workflow per workspace or team                                                              | partly                                                                                      | 3               |
| S22 | "What's new" panel fed by our own release notes                                                     | partly: iframe, needs a URL                                                                 | 3               |
| S23 | Cycle shortcut in the work item; custom shortcuts                                                   | partly                                                                                      | 3               |
| S24 | Read-only, scoped API tokens                                                                        | missing; sign-in sessions are **have**                                                      | 2 (security)    |
| S25 | Linear importer                                                                                     | missing; Jira, Asana, Pivotal, Trello, GitHub are **have**                                  | 3               |
| S26 | Threaded comment replies that collapse                                                              | missing                                                                                     | 3               |

## Order

- **Batch 1 (this pull request):** the three workspace modes, Automations (page, schedules, recipes), the
  getting-started checklist, the sidebar fix, assign to me, members CSV.
- **Batch 2:** L28 preferences (send comments on Enter, assign self when moved to started), a loop
  summary step, L3 recurring issues, L4–L5 filters and
  display, L9 team overview, L11–L12 project updates, statuses and templates, L18–L20 labels, members
  and permissions, L24 branch format, J1 onboarding questions, J3 project template gallery, J15 digest
  options, J23 goal updates, passkeys and two-step sign-in. Each needs a synced column or entity, so
  each brings a migration and its test.
- **Batch 2, Shortcut ideas (cheapest first):** S3 blocker badge, S1 card aging, S5 point roll-up
  (all client only), S17–S18 right-click actions and copy as Markdown, S6 parent auto-start, S7
  checklists, S11 cumulative flow and time in state, S19 next-cycle filter, S20 duplicate with
  sub-items, S24 read-only tokens.
- **Batch 3:** AI loop steps, documents hub, Pulse, releases, customer requests, SLAs, dashboards with
  gadgets, work types and workflows editor, announcement banner, brand colours, work item collector,
  teams and kudos.
- **Owner decisions:** invite links (who creates them, expiry), time tracking, in-app pull request
  reviews and the agent chat (Workers AI and GitHub API limits on free plans), coding agents, an app
  marketplace.
