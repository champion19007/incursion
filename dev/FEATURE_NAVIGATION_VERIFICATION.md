# Project tools navigation and UI verification

Verified locally on 2026-11-03 against the production preview at localhost:3000.

## Result

- Project tools (Agile, goals, boards, costs, timesheets) have a persistent native
  header and a sidebar reopen button. Portfolio has the same return path.
- Agile's eight views live under Agile planning in the existing project sidebar.
  The duplicate internal navigation is removed. URL parameters select views.
- Tabbed navigation also includes the added tools, with an Agile view selector.
- Cost reports emphasize planned, priced and remaining amounts with a breakdown.
  Goals, costs and Portfolio use underlined tabs. Editing uses native dialogs.
- Boards use horizontal groups and board settings open in a dialog. Empty card
  properties are omitted from board cards; table view retains its full columns.

## Checks

- PASS: web type checking (`feature-navigation-types-release.log`).
- PASS: production build, 11/11 tasks (`feature-navigation-build-complete.log`).
- PASS: 9 Node tests cover direct Agile destinations, old Wiki links, invalid views,
  history parameter preservation, money precision and API error handling
  (`feature-navigation-tests.log`).
- PASS: lint has zero errors; seven existing warnings in the edited file set.
  Portfolio has zero warnings/errors (`feature-navigation-lint-final.log`,
  `feature-portfolio-lint.log`).
- PASS: browser opened sidebar from Costs, Agile and Portfolio, navigated from
  mobile sidebar to Costs, and reopened it from the destination header.
- PASS: sidebar Kanban/Reports links, Back and refresh select the correct view.
  Tabbed mode's Agile view selector opened Reports through its URL.
- PASS: board creation, card creation, board/table switching, settings saving,
  goal creation and timesheet editing through dialogs. Timesheet total changed
  from 15m to 20m after saving the isolated verification entry.
- PASS: expense editing changed 650 to 700; report showed 9,300 remaining from
  a 10,000 budget. Filtering after the expense date excluded it; All dates
  restored the report.
- PASS: dialog Escape/cancel/close, native focus handling, light/dark themes and
  a 390px viewport. Document width stayed 390px, including the real backlog.
  The mobile sidebar button is 44x44px. Inter is inherited from the site.
- PASS: temporary project and all project-linked verification records were
  soft-deleted (`feature-ui-cleanup.log`). The original seven work items remain.

## UI delivery gate

- Hard gate PASS for changed surfaces: the journeys above run in the built app,
  real API responses back displayed values, and responsive content stays contained.
- Purpose gate PASS: native controls, Inter and semantic colors follow the current
  site's visual system; icons denote existing actions. No decorative assets added.
- Liveliness PASS: ENERGY 1 / RHYTHM 1 / MOTION 1, restrained site accent, consistent
  headers and compact navigation. Page titles and primary actions lead each view.
- Craftsmanship PASS for this change: direct URLs, browser history, keyboard dialog
  close, loading/empty/error states and both themes are preserved. Dark primary
  buttons use the site's inverse text token for readable contrast.

Known existing limitation: React hydration messages #418/#423 still occur during
initial preview loading, as observed before this change. The tested journeys
complete; this report does not claim the entire application has no bugs.

Screenshots are in `dev/screenshots`: `agile-project-sidebar.png`,
`agile-project-sidebar-mobile.png`, `project-boards-navigation.png`,
`project-boards-light.png`, `project-costs-navigation.png`, `project-costs-mobile.png`.
Boards/cost screenshots contain explicitly labelled temporary verification data.
