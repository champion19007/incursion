# Qwertyqas feature integration

Qwertyqas stays on Plane's React/TypeScript frontend, Django API and PostgreSQL database.
The other products provide capability references. This checkout does not embed their
services or copy their implementation. Existing Plane copyright and license notices stay.

This is a capability inventory, not a claim that every feature or edition of all six
products has been ported. A source component alone is not proof that its complete
workflow works in this community build. Entries marked “inspect” need that validation.

## Source references checked 2 November 2026

- [Leantime README](https://github.com/Leantime/leantime/blob/master/README.md):
  goals and metrics, idea boards, lean/business model canvas, SWOT, risks,
  retrospectives, milestones, timesheets, wikis, LDAP/OIDC and recording.
- [Taiga repository](https://github.com/kaleidos-ventures/taiga) and
  [Taiga Docker setup](https://github.com/taigaio/taiga-docker): the named repository
  and deployment repository are distinct. The Docker README documents Jira/Trello
  imports and supporting services. Audit the actual Taiga backend/frontend release
  before deciding that a sprint feature is absent or copying an implementation.
- [OpenProject README](https://github.com/opf/openproject): scheduling/Gantt,
  portfolio management, costs/budgets, meetings and collaboration. This overview
  includes the product family; verify Community availability for each detailed feature.
- [Focalboard repository](https://github.com/mattermost/focalboard): redirects to
  mattermost-community/focalboard, with desktop and server editions. Board templates
  and properties require a more detailed release-level comparison.
- [AppFlowy README](https://github.com/AppFlowy-IO/AppFlowy): documents, boards and
  native Flutter/Rust clients. A web feature does not provide native offline sync.

## Existing capabilities to reuse

| Capability                                          | Local source evidence                                        | Action                                          |
| --------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------- |
| Work items, subtasks, labels, priorities, assignees | db/models/issue.py; core/components/issues                   | Keep existing implementation                    |
| Board/list and calendar views                       | core/components/issues/issue-layouts                         | Inspect desired behavior before extending       |
| Cycles and sprint reporting                         | db/models/cycle.py; core/components/cycles/analytics-sidebar | Compare Taiga backlog, estimates and burndown   |
| Modules and project dates                           | db/models/module.py                                          | Compare milestone/release behavior              |
| Dependencies and relations                          | db/models/issue.py: IssueRelation                            | Extend existing relations for scheduling        |
| Timeline/Gantt components                           | core/components/gantt-chart                                  | Verify Community screens before replacing       |
| Project pages and editor                            | db/models/page.py; core/components/pages                     | Extend for document hierarchy/templates         |
| Roles and membership                                | db/models/project.py; db/models/workspace.py                 | Enforce for every new endpoint                  |
| Themes, language/timezone preferences               | core/components/settings/profile                             | Reuse existing controls                         |
| Webhooks, APIs, imports                             | db/models/importer.py; app/urls                              | Inspect each integration separately             |
| Auto-close/archive automation                       | core/components/automation                                   | Reuse; do not claim general workflow automation |
| Time tracking and weekly totals                     | db/models/time_entry.py; core/components/time-tracking       | Implemented in previous milestone               |

## Additions and remaining gaps

| Capability                                                                                                                  | Reference                     | Status                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project goals with target dates and linked work items                                                                       | Leantime                      | Implemented; API and browser checks passed                                                                                                                                                                                                  |
| Goal completion from linked work-item states                                                                                | Leantime                      | Implemented; API and browser checks passed                                                                                                                                                                                                  |
| Idea board with review states                                                                                               | Leantime                      | Implemented; API and browser checks passed                                                                                                                                                                                                  |
| Convert an idea to one work item; keep origin and goal link                                                                 | Leantime                      | Implemented; API and browser checks passed                                                                                                                                                                                                  |
| Numeric goal metrics / key results                                                                                          | Leantime                      | Implemented: baseline/current/target, units, increasing/decreasing progress, edit/delete                                                                                                                                                    |
| Lean/business model and SWOT canvases                                                                                       | Leantime                      | Structured board templates implemented                                                                                                                                                                                                      |
| Risk register and mitigation work items                                                                                     | Leantime/OpenProject          | Implemented with typed likelihood, impact, owner, review date and work-item links                                                                                                                                                           |
| Retrospective boards                                                                                                        | Leantime                      | Implemented with observation groups and work-item conversion                                                                                                                                                                                |
| Board templates and typed card properties                                                                                   | Focalboard                    | Implemented: seven templates, five property types, board/table views, grouping, archive/restore; advanced property editing pending                                                                                                          |
| Workspace-wide document hierarchy and reusable templates                                                                    | AppFlowy                      | Pending detailed comparison and implementation                                                                                                                                                                                              |
| Document/database views with shared task links                                                                              | AppFlowy/Focalboard           | Pending                                                                                                                                                                                                                                     |
| Project document templates: meeting notes, retrospective, risk review, SWOT, business model, project brief, decision record | AppFlowy/Leantime/OpenProject | Implemented using existing Pages; creation, editing and reload verified                                                                                                                                                                     |
| Advanced backlog/sprint refinements                                                                                         | Taiga                         | Added agile backlog, bulk creation/allocation, taskboard, swimlanes/WIP, discipline estimates, epic links/progress, severity, blocked reasons, custom properties, voting and CSV; see TAIGA_PARITY.md for exact coverage and remaining gaps |
| Scheduling constraints and dependency-aware date calculations                                                               | OpenProject                   | Pending; timeline UI alone is insufficient                                                                                                                                                                                                  |
| Cost rates, budgets and cost reports                                                                                        | OpenProject                   | Implemented: project currency/plan, effective-date rates, expenses, date filtering and explicit unpriced-time disclosure                                                                                                                    |
| Cross-project portfolio and assignment counts                                                                               | OpenProject                   | Implemented with active project-membership scope, progress/goals/risks/time and open assignments                                                                                                                                            |
| Capacity planning and availability calendars                                                                                | OpenProject                   | Pending                                                                                                                                                                                                                                     |
| Meetings, agenda items and action items                                                                                     | OpenProject                   | Meeting document and board templates implemented; scheduling/invitations and dedicated meeting permissions remain pending                                                                                                                   |
| Native offline clients and synchronization                                                                                  | AppFlowy/Focalboard           | Separate client/sync architecture; pending                                                                                                                                                                                                  |
| Recording and media storage                                                                                                 | Leantime                      | Pending                                                                                                                                                                                                                                     |
| LDAP/OIDC, second factor authentication                                                                                     | Leantime                      | Inspect present auth and edition support; pending                                                                                                                                                                                           |
| External chat integrations and plug-in API                                                                                  | Leantime/Taiga                | Inspect existing webhooks; pending                                                                                                                                                                                                          |

## Current screen contract

Open a project's **Goals & ideas** navigation item. Members can create goals/ideas;
only their creator or a project administrator can edit/archive them or convert an idea.
Guests and inactive members have no access. Lists paginate at 50 rows. Work-item and
goal pickers search the project rather than loading an unbounded workspace list.

Goals support a title, description, target date, status and up to 200 linked work items.
Completion comes from live work-item states; marking a goal achieved does not rewrite
its work items. Deleted, archived, draft and triage work items are excluded from links
and progress. Ideas can be linked to a goal, moved through review states, and converted.
Conversion uses a row lock and returns the existing work item on repeated requests.
If that work item is archived/deleted, restore it rather than silently duplicating it.

Archiving uses the edit form's status field. There is no bulk-delete UI. API deletion
uses the existing soft-delete mechanism. Relinking an accepted idea to another goal
adds its work item to that goal; previous goal links remain explicit and can be unlinked
in the goal editor.

Project Pages now offers **Create a page from a template**. Each of seven templates
creates an ordinary editable project page, including its collaborative Yjs document
and matching title. Users choose project-member or private visibility. Template text
is instructional guidance, not invented meeting dates, people, metrics or decisions.
These are document templates; they are not a structured cost/risk/meeting database,
canvas board engine, or automatic action-item assignment.

The separate **Boards & canvases** screen adds structured cards to those workflows.
Its seven original templates cover task tracking, retrospectives, risks, SWOT, Lean
canvas, business models and meetings. Each board owns its schema; changing one never rewrites a
template or another board. Supported properties are text, bounded numbers, dates,
single-choice lists and checkboxes. Board creators/admins can add properties. The API
also accepts field renaming and adding options, while preventing removal/type changes
that would discard saved values. The current UI exposes adding fields.

Cards can link existing work items or create one idempotently. Members can contribute
cards; only their creator or a project admin can edit them. Board creators/admins can
archive/restore the whole board, blocking card writes while archived. Board and table
views paginate at 50 cards, with search and selectable grouping. Column counts are
explicitly per page. Archived cards remain labelled and visible. There is no desktop
offline mode, drag/drop, formula field, multi-select field or arbitrary database relation
engine in this implementation.

Goals now support up to 20 measured key results. Each stores decimal baseline,
current and target values plus a unit. Progress supports increasing and decreasing
targets and is bounded to 0–100%. Goal owners/project admins manage measurements;
members can read them. They load when expanded and do not automatically mark goals
achieved or rewrite work-item states.

**Budget & costs** is available only to active project admins. Each project uses one
explicit three-letter currency code and planned amount. Hourly-rate history selects
the latest rate effective on each time entry's date. Expenses record actual dates,
amounts and descriptions. Labor estimates and expenses can be filtered by date;
time without an effective rate is disclosed and excluded from the priced total.
Calculations use decimal arithmetic and round after aggregation. The planned budget
is for the whole project, so the range comparison is labelled as the project plan
minus cost in the selected range. Rates/expense corrections recalculate estimates.
Currency changes are blocked while active rates/expenses exist. These are planning
estimates; invoicing, exchange conversion, tax rules and accounting close are separate.

The workspace **Portfolio** lists only active projects in which the caller has active
member/admin access. It reports current work-item completion/overdue counts, unarchived
goal achievement, open risk cards and logged time. Time obeys the existing timesheet
policy: project admins see project totals, ordinary members see only their own minutes.
The assignment view counts open assignments per person across that same project scope.
Multi-assignee items count once per assignee. Search and pagination apply to both views;
overdue dates use the caller's validated device timezone. Resource availability and
capacity planning remain separate.

## Design

The Taiga integration and its limits are documented in [TAIGA_PARITY.md](TAIGA_PARITY.md).
It extends existing work items/cycles instead of introducing a second task database.

Use the established Qwertyqas theme tokens, typography and project navigation. The
target icon identifies outcomes and matches existing navigation stroke weight.
Control boundaries use the existing tertiary text token for stronger contrast in both
default themes; structural card borders keep the existing subtle treatment.
Goals emphasize the outcome and linked completion; ideas use real review columns,
stacked at narrow widths. Text labels carry status, including in monochrome themes.
ENERGY 1 / RHYTHM 1 / MOTION 1. No new branding assets or decorative animation.

## Delivery checks

Run the isolated API contract suite including planning and time tracking, web TypeScript,
targeted lint, a production build, and a browser walkthrough. Verify both light and dark
themes and a narrow viewport. Record outcomes in VERIFICATION.md. Public deployment
and billing remain separate from feature integration.

# Planning workbench revision

The redesigned backlog, aligned boards, role controls, wiki, reports, import/export,
templates, project transfer and provider adapters are described in
[TAIGA_WORKBENCH.md](TAIGA_WORKBENCH.md). That document also records the remaining
differences from Taiga; full parity is not claimed.
