# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Mostly small software teams (3-20 people: developers, a PM, a designer) and solo developers or
founders tracking their own work; some larger engineering organizations with several teams. They
live in the app all day: triaging, moving work through states, writing specs, planning sprints.

## Product Purpose

Incursion is an open-source alternative to Jira and Linear: work items, sprints (cycles), epics,
docs, goals and budgets in one app, so a team doesn't juggle four tools. Success is a team that
plans and ships without leaving it, and finds it as pleasant and fast as the paid tools.

## Positioning

Fast because it keeps a copy of the workspace in the browser; no server to run (Cloudflare Workers,
one small database per workspace); free software under the AGPL that you can run in your own
Cloudflare account. Pro features (AI PM, integrations, analytics, enterprise) live in a separate
service, never in this repository.

## Operating Context

Desktop browser for most work, phone for checking and quick updates. Keyboard-heavy users.
Light and dark themes both in daily use.

## Capabilities and Constraints

- Built on a Plane fork: React Router 7 SPA, MobX, Tailwind v4 tokens in
  `packages/tailwind-config/variables.css`, shared components in `packages/ui` and `packages/propel`.
- Terms used in the UI: work item, project, cycle (sprint), module, epic, doc, state, label,
  priority, Home, Inbox.
- Per-project workflows (states and the board's column logic) are owned by other work; restyle
  them, don't change their behavior.

## Brand Commitments

- Name: Incursion. The logo may change (owner confirmed).
- Binding reference (owner, 2026-12-15): the UI/UX must reach the level of Linear and Shortcut,
  as a hybrid of both: Linear's speed, calm and polish details; Shortcut's friendly story cards
  and personality.

## Evidence on Hand

- Demo workspace from `apps/edge/seed-local.mjs` (synthetic data).
- README screenshots in `docs/screenshots/`.

## Product Principles

1. Speed is the feature: nothing should feel slower than the data underneath it.
2. Calm by default, colour with a job: state, priority, labels and the one primary action.
3. Work items are the hero; chrome steps back.
4. Familiar patterns over invented ones; teams should feel at home on day one.

## Accessibility & Inclusion

WCAG AA contrast in both themes; full keyboard use; 36px touch targets on phones.
