# Qwertyqas product fork

Base: Plane v1.4.3, commit 37a15d99231042b3ff5a4401fed479fdbec9effe.
Working branch: codex/plane-timesheets. Upstream: https://github.com/makeplane/plane.

## First milestone: time tracking

- Log a date, integer duration in minutes, and optional note against an existing work item.
- Show personal weekly entries, daily totals, and weekly totals within a project.
- Let project administrators view the project's weekly entries and totals.
- Let each member edit or delete their own entries; administrators cannot rewrite another member's entries.
- Require active workspace and project membership. Guests cannot use time tracking.
- Reject future dates, invalid durations, and work items from another project.

The implementation uses Plane's users, projects, work items, Django API, React interface,
and PostgreSQL database. It introduces no Leantime code or separate PHP service.

The time form and timesheet use Plane's existing typography, surfaces, borders and focus
patterns. The clock icon identifies a time-related navigation destination. The weekly
total is the focal point; daily totals and entries support review. No decorative motion.
Design dials: ENERGY 1 / RHYTHM 1 / MOTION 1.

Qwertyqas uses the existing interface typography and theme tokens. A text wordmark
identifies the product, with a Q monogram for the favicon. The dashboard clock uses
device time for both date and time, shows the timezone, and updates every second.
The inherited customer-logo promotion and vendor checkout are removed from the
preview flow; paid plans are not offered until the product has its own billing.

## Implemented integration capabilities

- Project goals, linked work-item completion, decimal measured key results, and an idea board.
- Idempotent idea/card conversion into project work items.
- Seven structured board templates with typed properties, grouping, table view and archive/restore.
- Seven editable page templates using the existing collaborative document editor.
- Project budgets, effective-date hourly rates, expenses and date-filtered cost estimates.
- Workspace portfolio and open-assignment reports scoped to active project membership.
- Agile backlog/sprint planning, swimlane and story taskboards, discipline estimates,
  epic links/progress, WIP warnings, custom work-item properties, severity, blocked
  reasons, voting and filtered CSV export.

See FEATURE_INTEGRATION.md for sources, behavior, access rules and remaining gaps.
These capabilities share the existing users, projects, API and PostgreSQL database.

## Remaining capability work

1. Remaining Taiga parity items tracked explicitly in TAIGA_PARITY.md, including
   archive import/export, custom permission roles, rich-text custom properties,
   provider adapters, report differences and further board interactions.
2. Dependency-aware scheduling and resource availability/capacity planning.
3. Workspace document hierarchy, richer database relations/formulas and further board controls.
4. Dedicated meeting scheduling/invitations, identity integrations and recording workflows.
5. Native offline clients and synchronization.

Audit the selected release before implementing any feature already present. Check the
license and maintenance status of each component before copying code. Preserve upstream
copyright and license notices. Billing and production deployment are separate milestones.

# Planning workbench implementation update

See [TAIGA_WORKBENCH.md](TAIGA_WORKBENCH.md) for the implemented Taiga-inspired
planning experience and the remaining parity gaps. Implementation uses the current
application and database, including native work items, cycles and Pages.
