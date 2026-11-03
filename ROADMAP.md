# Qwertyqas roadmap

Open work as of 2026-11-03, in suggested order. Each numbered item is sized for one
Claude Code session: paste its heading and bullets as the prompt. Background lives in
[TAIGA_PARITY_REVIEW.md](TAIGA_PARITY_REVIEW.md),
[dev/SECURITY_ARCHITECTURE_REVIEW.md](dev/SECURITY_ARCHITECTURE_REVIEW.md) and
[LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md).

Items 4 and 12 both edit the Agile screens; run them one after the other, not in
parallel.

## 0. Repository setup

1. **Trim the GitHub Actions inherited from Plane** (`.github/workflows/`).
   - `codeql.yml` and `react-doctor.yml` run on every push; CodeQL needs GitHub
     Advanced Security on private repositories.
   - `check-version`, `copyright-check` and `i18n-sync-check` run on every pull
     request. New files lack Plane's copyright header, so `copyright-check` fails.
   - Keep `pull-request-build-lint-api.yml` and `pull-request-build-lint-web-apps.yml`;
     remove or adapt the rest. Done when a trivial pull request shows only green checks.
2. **Normalise line endings.** Add `.gitattributes` with `* text=auto eol=lf` and
   renormalise. Windows checkouts with `core.autocrlf=true` currently produce CRLF
   files that `pnpm check:format` rejects.
3. **Give each package its own TypeScript build cache.**
   `packages/typescript-config/base.json` sets
   `tsBuildInfoFile: ".turbo/tsconfig.tsbuildinfo"`, which resolves to one shared file
   for every package. A stale shared cache once reported a false ProseMirror type
   error. Done when each package writes its own `.tsbuildinfo`.

## 1. Finish in-progress features

4. **Custom priorities: user interface.** The backend is complete and tested
   (`apps/api/plane/tests/contract/app/test_agile_priorities.py`).
   - Configuration (`AgileConfiguration.priorities`) is a list of
     `{id, name, level}`. `level` is a native priority:
     `urgent | high | medium | low | none`.
   - The item API returns `agile_priority`; PATCH `priority` sets it and the native
     level. Backlog accepts `?priority=<id>`.
   - Add a Priorities section to `apps/web/core/components/agile/configuration.tsx`, a
     select to `item-editor.tsx`, and a filter to `project-agile.tsx`. Update types in
     `apps/web/core/services/agile.service.ts`.
   - Show the custom name only while its `level` equals the item's native `priority`
     (same rule as the CSV export).
   - Add "priority" to the history field names in `agile/history.tsx`.
   - Add every new label to `packages/i18n/src/locales/*/agile.json` (19 locales).
5. **Explain commit commands in the UI.** GitHub/GitLab/Bitbucket pushes containing
   `ABC-12 #state-slug` move work (implemented in
   `apps/api/plane/app/views/agile_integrations.py`). Extend `agile.admin.providers_hint`
   in all 19 locales.
6. **Translate classification and severity names.** Implement `useAgileLabels()` in
   `apps/web/core/components/agile/labels.ts` (marked `TODO(human)`). Keys already
   exist under `agile.kinds.*` and `agile.severities.*`.
7. **Translate the planning error fallback.** `planningError()` in
   `apps/web/core/components/planning/styles.ts` returns an English sentence and is
   called from 27 places.

## 2. Remaining Taiga parity

8. **Taiga import: attachments and external epics.** Store files embedded in Taiga
   JSON exports in object storage, within existing upload limits. Keep epic links that
   point outside the imported pack as text references instead of a warning.
   Code: `apps/api/plane/app/views/agile_portability.py` (`taiga_pack`).
9. **Taiga wiki import as rich text.** Convert Taiga Markdown to HTML instead of
   importing it as plain text.
10. **Public read-only projects.** An administrator opts a project in; anonymous
    visitors can read the backlog, board and wiki. Security-sensitive: needs
    unauthenticated endpoints, rate limits and tests proving private pages,
    comments, costs and member data never leak.
11. **Smaller parity gaps** (see TAIGA_PARITY_REVIEW.md): saved filters, Taiga sprint
    lifecycle, transferring work with logged time, history-backfilled reports, and a
    notification equivalence review.

## 3. User interface

12. **Polish the added screens.** Bring the Agile board, backlog, boards, costs and
    planning screens closer to Taiga's layouts while keeping the current theme tokens
    and Inter font. Reference screenshots were not committed; attach them to the
    session.

## 4. Before a public deployment

13. **Dependency advisories.** `pnpm audit --prod` reports 0 critical/high and
    9 moderate plus 4 low entries; review reachability and upgrade where practical.
14. **Production settings.** Real domain and TLS; HTTPS-only `CORS_ALLOWED_ORIGINS`
    (enables HSTS and secure cookies in `plane/settings/production.py`);
    `DEBUG=0`; decide on `SECURE_SSL_REDIRECT` and `SECURE_HSTS_INCLUDE_SUBDOMAINS`.
15. **Integration secrets.** Webhook secrets and Slack URLs are stored unencrypted in
    the database. Decide on encryption at rest and rotation.
16. **Operations.** Backups with a tested restore, monitoring and alerting, rate-limit
    coverage, and a load test.

## 5. Verification still owed

17. **Signed-in browser check.** Review translated screens and look for React
    #418/#423 hydration errors on authenticated pages; both were only verified
    signed out.
18. **Full backend suite.** 781 tests passed before custom priorities; after them only
    the 78 Agile tests were run.
19. **Native-speaker review** of the 18 non-English `agile.json` files.
20. **Update the reviews.** Record commit commands and custom priorities in
    TAIGA_PARITY_REVIEW.md and dev/SECURITY_ARCHITECTURE_REVIEW.md.
21. **Upstream lint leftovers.** Unused imports in
    `apps/api/plane/app/views/issue/sub_issue.py` and
    `apps/api/plane/app/views/project/invite.py`; left as-is to stay close to Plane.

## Commands and gotchas

```bash
pnpm install
pnpm check                       # format, lint and types for every package
pnpm turbo run check --continue  # report every failure instead of stopping at the first
python -m ruff check apps/api
```

Backend tests need Docker:

```bash
docker compose -p plane-tests -f docker-compose-test.yml -f docker-compose.product-test.yml run --rm api-tests pytest --create-db
```

- `pytest.ini` enables `--reuse-db`. After adding a migration, run once with
  `--create-db` or unrelated tests fail on missing columns.
- `packages/i18n/locales` is a symlink to `src/locales`. Never stage files beneath it.
  On Windows it is a junction marked skip-worktree; if `git status` lists files under
  it, run `git reset -- packages/i18n/locales`.
- The pre-commit hook runs `oxfmt` and `oxlint --deny-warnings` on staged files. Fix
  warnings rather than skipping the hook; when one hook task fails, lint-staged kills
  the others, which looks like a crash but is not the cause.
- After adding locale keys, check them with `intl-messageformat`. In ICU messages a
  straight apostrophe before `{` escapes the placeholder.
