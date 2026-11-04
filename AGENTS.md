# Agent Development Guide

## Standing priorities (apply to every task)

Optimise for the lowest **running cost** and the lowest **ongoing maintenance**. Build effort
can be high. When these rules conflict with a task, follow the rules and say so.

1. **Cloudflare only in the end.** The target is Workers, Durable Objects, R2 and static
   assets (`apps/edge`, plan in `docs/edge-rewrite.md`).
   - The Docker/VM stack (`deploy/vm`) and the Django app (`apps/api`) are temporary.
   - Keep them minimal, and add no new features to Django. Security and data-migration
     fixes are allowed.
   - Shut them down using the checklist in `docs/edge-rewrite.md`, once the Phase 7 data
     migration is verified.
2. **Minimal dependencies.** Prefer built-in platform features (Web APIs, WebCrypto, Workers
   bindings, GitHub-native tooling) over libraries.
   - Every new dependency needs a note in its pull request saying why it is needed and what
     the built-in alternative would cost.
   - Pin exact versions, at least two weeks old.
   - Dependabot updates merge automatically only when every required check passes
     (`.github/dependabot.yml`, `.github/workflows/dependabot-automerge.yml`).
3. **Automatic, forwards-only schema migrations.** Each Durable Object database stores its
   schema version and migrates itself when the object wakes (`apps/edge/src/sql.ts`).
   - Never edit a released migration; append a new one.
   - Every migration has tests.
   - Never require a manual migration step.
4. **Automated safety nets.** These must exist before real data lives in edge:
   - A nightly export of every workspace to R2, kept for 14 days.
   - A scheduled restore test: restore one random workspace into a scratch object and
     compare row counts, reporting any failure.
   - Email alerts (via Resend) when errors spike or usage passes 70% of any free-plan limit.
5. **Tests are mandatory.** Sync, permissions and every feature need tests, and they run in
   CI on every pull request. A change without tests is not done.
6. **Simple, readable code beats micro-optimisation.** If an optimisation makes the code
   harder to maintain for a small saving, skip it and say why in the pull request.
7. **Runbook.** Keep `docs/operations.md` current: deploy, rollback, restore, rotate
   secrets, and the response to each alert. Short and step-by-step. Update it in the same
   pull request as any change to operations.

## Commands

- `pnpm dev` - Start all dev servers (web:3000, admin:3001)
- `pnpm build` - Build all packages and apps
- `pnpm check` - Run all checks (format, lint, types)
- `pnpm check:lint` - OxLint across all packages
- `pnpm check:types` - TypeScript type checking
- `pnpm fix` - Auto-fix format and lint issues
- `pnpm turbo run <command> --filter=<package>` - Target specific package/app
- `pnpm --filter=@plane/ui storybook` - Start Storybook on port 6006

## Code Style

- **Imports**: Use `workspace:*` for internal packages, `catalog:` for external deps
- **TypeScript**: Strict mode enabled, all files must be typed
- **Formatting**: oxfmt, run `pnpm fix:format`
- **Linting**: OxLint with shared `.oxlintrc.json` config
- **Naming**: camelCase for variables/functions, PascalCase for components/types
- **Error Handling**: Use try-catch with proper error types, log errors appropriately
- **State Management**: MobX stores in `packages/shared-state`, reactive patterns
- **Testing**: All features require unit tests, use existing test framework per package
- **Components**: Build in `@plane/ui` with Storybook for isolated development

## Backend tests (Docker)

The Django/pytest suite for `apps/api` runs in an isolated stack defined by `docker-compose-test.yml` at the repo root.

Prereq (once): `./setup.sh` — generates `apps/api/.env` from `.env.example`.

- Full suite: `docker compose -f docker-compose-test.yml up --build --abort-on-container-exit --exit-code-from api-tests`
- Subset: `docker compose -f docker-compose-test.yml run --rm api-tests pytest -m unit`
- Teardown: `docker compose -f docker-compose-test.yml down -v`

CI runs the same suite without Docker on every pull request that touches `apps/api` (job `test-api` in `.github/workflows/pull-request-build-lint-api.yml`, using Postgres and Valkey service containers).

See `apps/api/tests/RUNNING_TESTS.md` for the full walkthrough and troubleshooting; see `apps/api/tests/TESTING_GUIDE.md` for test conventions and fixtures.
