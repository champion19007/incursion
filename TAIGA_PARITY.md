# Taiga capability integration — initial milestone

This file records the first milestone. The later redesign, added capabilities and
remaining limits are documented in [TAIGA_WORKBENCH.md](TAIGA_WORKBENCH.md), which
supersedes the pending/coverage statuses below.

Reviewed on 2 November 2026. This is a functional port into Qwertyqas's React,
TypeScript, Django and PostgreSQL application. Taiga's backend already uses Python
and Django. Its frontend is a separate application. No Taiga runtime, database,
frontend bundle or source file is shipped inside Qwertyqas.

## Reference source

The backend reference checkout is pinned to
`830978962987b0de8856f5bb6344ba06399dc1aa`, stored outside this application in
`../taiga-reference-back`. Source links below identify the behavior reviewed:

- [Stories and discipline points](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/userstories/models.py)
- [Sprint allocation and direct child tasks](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/milestones/services.py)
- [Epics and related stories](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/epics/models.py)
- [Issue severity and type](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/issues/models.py)
- [States, swimlanes and WIP configuration](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/models.py)
- [Blocked work](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/mixins/blocked.py)
- [Custom property types](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/custom_attributes/choices.py)
- [Concurrent editing](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/occ/mixins.py)
- [Votes, watchers and permission categories](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/userstories/permissions.py)
- [Wiki model](https://github.com/taigaio/taiga-back/blob/830978962987b0de8856f5bb6344ba06399dc1aa/taiga/projects/wiki/models.py)
- [Frontend repository](https://github.com/taigaio/taiga-front)

## Coverage

“Existing” means reuse the Qwertyqas/Plane capability, not binary compatibility with
Taiga. “Added” describes the new implementation. This matrix does not certify every
screen, plugin, import format or permission combination of Taiga.

| Taiga capability                                                                                                | Qwertyqas implementation                                                                          | Coverage                                                            |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Stories, tasks, issues and epics                                                                                | Classification on existing work items                                                             | Added                                                               |
| Bulk creation                                                                                                   | Up to 50 titles per atomic request; normal work-item references                                   | Added                                                               |
| Tasks beneath stories                                                                                           | Existing parent relation, creation from backlog, taskboard by parent                              | Added screen using existing relation                                |
| Task/issue promotion                                                                                            | Change classification; promoting a child to story/epic detaches its parent and records the change | Added                                                               |
| Product backlog                                                                                                 | Search/filter, unscheduled backlog, pagination and keyboard-operable ordering                     | Added                                                               |
| Sprint planning                                                                                                 | Bulk allocation to existing cycles; optional direct child-task allocation                         | Added                                                               |
| Sprint dates and cycle management                                                                               | Existing Cycles screens                                                                           | Existing                                                            |
| Sprint progress and burndown                                                                                    | Existing Cycles reports using native work-item estimates/history                                  | Existing; discipline-point burndown remains separate                |
| Taskboard grouped by story                                                                                      | Group current page of tasks under their parent, with state columns                                | Added                                                               |
| Kanban                                                                                                          | Existing native board plus agile board grouped by swimlane/state                                  | Added swimlane screen                                               |
| Swimlanes                                                                                                       | Project-specific named lanes and filters                                                          | Added                                                               |
| State and lane/state WIP thresholds                                                                             | Project-wide counts and warning thresholds, including counts beyond the current page              | Added                                                               |
| Discipline/role estimates                                                                                       | Configured disciplines, decimal points, explicit zero and unknown values                          | Added                                                               |
| Epic/story links                                                                                                | Multiple epics per item, including joined projects in the same workspace                          | Added with membership-scoped progress                               |
| Epic progress                                                                                                   | Live completion of linked work visible to the viewer                                              | Added                                                               |
| Blocked flag and reason                                                                                         | Nonempty reason marks blocked work; clear the reason to unblock                                   | Added                                                               |
| Client and team requirement flags                                                                               | Editable independent flags                                                                        | Added                                                               |
| Issue severity                                                                                                  | Wishlist, Minor, Normal, Important, Critical                                                      | Added; arbitrary severity vocabularies pending                      |
| Priority, state, assignees, tags, due dates                                                                     | Existing work-item fields, labels and settings                                                    | Existing                                                            |
| Custom text, multiline, number, date, URL, checkbox and choice properties                                       | Project schema and validated values on work items                                                 | Added                                                               |
| Custom rich-text property                                                                                       | Native description/editor available; separate rich-text property type                             | Pending                                                             |
| Comments, mentions, attachments and reactions                                                                   | Existing work-item detail                                                                         | Existing                                                            |
| Watching and notifications                                                                                      | Existing subscribers/notifications                                                                | Existing; delivery depends on instance mail configuration           |
| Member voting                                                                                                   | Existing vote records exposed in agile work-item properties                                       | Added authenticated controls                                        |
| Work-item and description history                                                                               | Existing activity/version system plus versioned agile-property changes                            | Added agile history                                                 |
| Concurrent editing protection                                                                                   | Reject stale agile-property/configuration writes with 409                                         | Added                                                               |
| CSV export                                                                                                      | Current filters across pages, discipline/custom columns and spreadsheet-formula protection        | Added, maximum 10,000 rows                                          |
| Wiki                                                                                                            | Existing collaborative project Pages and page templates                                           | Existing; Taiga wiki slugs/sidebar/import format are not replicated |
| Dashboards, assigned work and discovery                                                                         | Existing Home, Your work, Projects, Portfolio                                                     | Existing; exact Taiga timeline parity pending                       |
| Project configuration and roles                                                                                 | Existing project settings plus administrator-only agile configuration                             | Existing fixed roles; arbitrary Taiga permission roles pending      |
| Public project access                                                                                           | Existing application policy                                                                       | New agile endpoints require active workspace/project membership     |
| Search, filters, language and theme preferences                                                                 | Existing application controls                                                                     | Existing; new agile labels currently English                        |
| REST API, webhooks and integrations                                                                             | Existing API/integration framework                                                                | Provider-specific Taiga adapter parity pending                      |
| Taiga project export/import and project duplication/templates                                                   | Existing generic import/export facilities do not promise Taiga archive compatibility              | Pending                                                             |
| Separate backlog/sprint/Kanban ordering, cross-project story transfer, independent status/priority vocabularies | Current port shares native project work-item ordering and state/priority settings                 | Pending                                                             |
| Drag/drop between new swimlanes and taskboard columns                                                           | Native board retains its controls; new agile screen uses forms and order buttons                  | Pending                                                             |
| Full project activity timeline, Taiga-specific reports and administration extensions                            | Existing native reports remain available                                                          | Pending detailed equivalence work                                   |

## Access and data rules

- New agile endpoints require an active workspace membership and active project
  membership, each with member/admin access. Guest and inactive access is rejected.
- All members can refine shared project work. Only project administrators change
  lanes, disciplines, custom-property schemas and WIP limits.
- Epic lookup/linking is limited to active member projects in the same workspace.
  Counts and returned epic links respect the caller's project memberships. Hidden
  epic links survive unrelated edits; history redacts inaccessible epic references.
- Draft, deleted, archived and triage work items are excluded. Archived projects
  and archived cycles cannot be selected for new allocation. Ended cycles reject
  new work, matching the existing native cycle policy.
- Allocation is atomic and records native cycle activity. It changes membership,
  not work-item state. Explicit task promotion records the removed parent link.
- Schema identifiers/types and existing choices cannot be removed through this
  interface. Values are merged on PATCH; null clears a property or unknown estimate.
- WIP thresholds warn, rather than blocking edits. Counts include all current work
  items and direct/other child tasks. Board card counts are labelled per page.
- Discipline estimates are separate from the native project estimate scale. A sum
  of known estimates can coexist with unestimated disciplines, which the UI names.
  Existing burndown charts continue using their native estimate/history semantics.
- CSV export is scoped to the current project and filters, not just the visible
  page. Formula-like cells are prefixed with an apostrophe for spreadsheet safety.

## Design and operation

Use existing Qwertyqas typography, theme tokens and project navigation. The added
list icon identifies ordering/planning. ENERGY 1 / RHYTHM 1 / MOTION 1. No new logo,
illustration, avatar or decorative animation. Forms have labelled controls, visible
focus, loading/empty/error states and 44px control targets. Ordering has explicit
buttons usable without drag/drop. Boards reflow into vertical columns on phones.

Migrations: `0128_agile_planning` and `0129_agile_history`. The original work-item,
cycle, comment, attachment, vote and user records stay in use. Full source notices
and the base application's license are retained. Public hosting, billing and
external service configuration are not implied by feature availability.

Verification results are recorded in VERIFICATION.md after the final checks.

The local Windows preview publisher also handles persistent entry-file read locks
with a bounded retry and copy fallback. This is local preview behavior, not a public
production deployment. The old client assets remain available for already-open tabs.
