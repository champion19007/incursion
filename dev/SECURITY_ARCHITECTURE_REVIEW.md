# Qwertyqas architecture and security review

Date: 2026-11-03. Verdict: **not ready to certify for public/customer deployment**.
This is a targeted local source review and regression assessment, not a complete
penetration test or a guarantee against defects, data leaks or memory leaks.

## Scope and environment

- Monorepo: React/TypeScript web app, Django app/API, collaborative editor service,
  PostgreSQL, Valkey/Redis, RabbitMQ/Celery and MinIO-compatible storage.
- Reviewed added Agile, planning, board, cost, time and Portfolio flows, shared
  project role enforcement, integration boundaries, local Compose and startup.
- Local app: localhost:3000; backend localhost:8000. Exploit regressions ran in the
  isolated `plane-tests` stack with temporary accounts/projects, not customer data.
- No hosted production environment or external customer tenancy was tested.
- No code was uploaded to a cloud scanner. Strix 1.7.0 is installed, but its model
  and API-key environment variables are unset; no Strix scan verdict is claimed.
- Provider delivery tests mock outbound Slack requests. No Slack messages or
  external provider configuration were created for this review.

## Confirmed issues fixed

### S1: work creation through a conversion permission bypass

An active member assigned `view_work` and `edit_work`, without `create_work`, could
POST an owned idea/card conversion and receive 201 with a new native work item.
The generic action classifier treated conversion as editing.

The shared policy now requires `create_work` for idea/card conversion routes.
Ownership and native membership checks still apply. Regression tests assert 403,
no new work item, and no new linked issue on either source record.

### S2: workspace names influenced action authorization

The classifier searched the actual request path. Workspace slugs such as `pages`,
`cycles` and `reports` could select a wiki/sprint/report permission instead of the
work-item permission. This both blocked legitimate operations and allowed creation
for a role that lacked creation rights.

The classifier now uses Django's resolved route pattern, so path parameter values
cannot select permissions. Tests cover legitimate access and denied creation with
these slugs, plus `wiki` and `members`. Real API-key routes are also covered.

Source for S1/S2: `apps/api/plane/app/permissions/agile_policy.py`.
Regression cases: `apps/api/plane/tests/contract/app/test_security_boundaries.py`.
Evidence: the original 10 cases all failed before the patch and all passed after it
(`security-boundaries-before.log`, `security-boundaries-after.log`).

### S3: local infrastructure published on all host interfaces

Docker reported API 8000, PostgreSQL 5432, Redis 6379, object storage 9000 and its
console 9090 published on `0.0.0.0`/IPv6 all-interfaces. Redis also reported
`protected-mode no` and accepted the local inspection without authentication.
Reachability from another computer was not tested; host firewall rules matter.

`docker-compose-local.yml` now binds these published ports to `127.0.0.1`. The
running containers were recreated using their existing persistent volumes.
Docker confirmed the new bindings. Database/cache/storage/API/worker services
returned healthy. Storage still returned HTTP 200 from the API container through
its configured host endpoint. The timesheet loaded in the browser afterwards.

## Verification results

| Check                                                                                                     | Result                                                                                                                            | Evidence                                                          |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Added feature and security API regressions                                                                | 188 passed                                                                                                                        | `security-feature-regression.log`                                 |
| Full API suite after dependency upgrades (Django 5.2.18, DRF 3.18.3, PyJWT 2.15.1, OTel 1.45.2, pip 26.3) | 781 passed                                                                                                                        | `plane-tests` stack with `docker-compose.product-test.yml`        |
| Collaborative editing permission/revocation tests                                                         | 5 passed                                                                                                                          | `security-live-policy.log`                                        |
| Original authorization exploit cases                                                                      | 10 failed before, 10 passed after                                                                                                 | `security-boundaries-before.log`, `security-boundaries-after.log` |
| Auth boundaries                                                                                           | Member/admin/guest/inactive/cross-project checks in the feature suite; API-key role tests; unauthenticated tool access denied     | Same API logs and test sources                                    |
| Private page export                                                                                       | Another member's private page omitted from the planning pack                                                                      | `test_security_boundaries.py`                                     |
| Webhook/input boundaries                                                                                  | Signature, repository, replay and connection-owner checks; bounded/validated import, rich-text sanitization and scoped references | Agile contract tests                                              |
| Local services                                                                                            | Healthy after applying loopback bindings                                                                                          | `security-local-services.log`, `security-local-api.log`           |
| Secret-file handling                                                                                      | Root/app `.env` files are ignored and not tracked                                                                                 | `git check-ignore` / `git ls-files` inspection                    |
| Browser smoke                                                                                             | Real project timesheet loaded with 0m and its sidebar reopen control after backend restart                                        | `screenshots/security-timesheet-smoke.png`                        |

Source secret-pattern inspection was limited to common private-key/token formats.
It matched a credential-shaped value in an existing OpenAPI response example;
that is not evidence of an active credential. Full Git history, deployed secret
stores, backups and every log were not scanned. No secret values are included in
this report.

## Remaining release blockers and unverified areas

1. **Dependency advisories: critical/high remediated; moderate/low remain.**
   The original scan (`security-js-audit.json`) reported 1 critical, 32 high, 24
   moderate and 8 low entries. Catalog and override bumps in `pnpm-workspace.yaml`
   (proxy-addr, axios, react-router, undici, prosemirror-view/model, markdown-it,
   follow-redirects, body-parser, compression, nanoid, brace-expansion, sharp,
   source-map-js, zod 4) bring `pnpm audit --prod` to 0 critical, 0 high, 9
   moderate and 4 low. Backend pins now use Django 5.2.18, DRF 3.18.3, PyJWT 2.15.1
   and OpenTelemetry 1.45.2/0.66b2 (the tracestate ReDoS is reachable through the
   Django instrumentation), and the API images upgrade pip to >=26.1.2 before
   installing requirements. The remaining moderate/low entries still need review.
2. **Use production serving and HTTPS configuration before public deployment.**
   The local runner uses Django `runserver` and `plane.settings.local` with DEBUG
   enabled. The local deployment check reports five warnings: DEBUG, missing HSTS,
   HTTPS redirect, secure session cookies and secure CSRF cookies. Even checking
   production settings with the current environment reports the four HTTPS/cookie
   warnings. These settings are suitable only for the current local HTTP workflow.
   Production needs a real domain/TLS termination and the corresponding settings;
   forcing HTTPS cookies on localhost HTTP would break the current session flow.
   `plane.settings.production` now enables HSTS (`SECURE_HSTS_SECONDS`, default one
   year) whenever every `CORS_ALLOWED_ORIGINS` entry is HTTPS, the same condition
   that already makes session/CSRF cookies Secure. `SECURE_SSL_REDIRECT` and
   `SECURE_HSTS_INCLUDE_SUBDOMAINS` are opt-in environment flags because TLS normally
   terminates at the proxy. A hosted deployment with real TLS is still unverified.
3. **Backups, recovery, isolation and capacity need deployment-level evidence.**
   Persistent volumes are not a tested backup plan. Restore drills, tenant usage
   quotas, upload budgets, rate-limit coverage, worker/broker outage recovery,
   load/soak tests, memory profiling, monitoring/alerting and HA/DR were not proven.
4. **Secret lifecycle needs a production decision.** Integration webhook secrets
   and Slack URLs are stored in database fields. Access controls and API response
   restrictions are present, but database/backup encryption, key management and
   rotation were not verified in a hosted environment.
5. **Preview hydration errors not reproduced unauthenticated.** After the React
   Router 7.18.2 upgrade, a fresh production preview build hydrated without
   React #418/#423 on the root URL and on a deep project link (served the same
   prerendered `index.html`). Signed-in screens were not re-checked.
6. **Feature completeness is separate from security.** The feature-family matrix
   in `TAIGA_PARITY_REVIEW.md` records remaining Taiga differences. Neither the UI
   work nor the passing suite establishes complete Taiga parity.

For dependency triage, two concrete upstream references are the
[proxy-addr maintainer advisory](https://github.com/jshttp/proxy-addr/security/advisories/GHSA-jqcg-44mw-7w3h)
and the [ProseMirror paste-handling advisory](https://github.com/ProseMirror/prosemirror-view/security/advisories/GHSA-c8x8-7fp4-3x9w).
The proxy-addr issue depends on particular trust-subnet configurations; this review
did not demonstrate that configuration or its exploit in Qwertyqas. ProseMirror's
maintainer describes a paste-triggered browser-script risk in affected versions;
this review did not run a browser exploit of that dependency.

## Design assessment

Reusing native work items/Pages and one database avoids duplicate identity and
cross-database synchronization paths. Added endpoints perform workspace/project
membership checks; cost access also requires project administrator access.
Project locks, database transactions and version conflicts protect selected
multi-record operations. Cross-project epic references are filtered by membership;
transfers require administrator access to both projects in the same workspace.

Those controls are backed by the tests above. They do not establish universal
coverage: native workflows, workspace aggregates, external infrastructure, all
role combinations and all concurrency/failure conditions were not exhaustively
tested. Production release work should prioritize dependency updates, production
configuration, targeted external/authenticated testing, and recovery/load evidence.
