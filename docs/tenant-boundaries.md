# Tenant boundaries: route audit

An audit of every route in `apps/edge/src/index.ts` (and MCP in `src/mcp/handler.ts`) for one
question: can a person, token or address reach past the workspace it belongs to? Done for the
Stage 1 roadmap item, December 2026, against `main` at 4a194da.

## How the boundary works

- **Who is calling:** `authenticate` (session cookie, session bearer token, or personal API token)
  or `authenticateSession` (sessions only: account, token and secret routes). A session is
  re-checked against `AuthDO` at most every 30 s per isolate (`SESSION_CACHE_TTL_MS`).
- **Which workspace:** `resolveWorkspace(slug)` only turns the slug into the workspace id; it does
  **not** check membership. Membership is checked by the next call: either the route
  (`requireWorkspaceAdmin`, `stub.roleFor`, `stub.info`) or the `WorkspaceDO` method, which reads
  the caller's role from its own `members` table (`roleOf`). Every row below says which.
- **IDs inside a workspace:** each workspace is its own Durable Object with its own SQLite, so an
  item, project, comment, page or template ID from another workspace cannot be found at all.
  Within a workspace, the sync engine (`workspace/sync/model.ts`, `authorize` per entity) checks
  project role and visibility for every write; REST reads go through `workspace/rest.ts`.
- **Files:** every object is under `ws/<workspaceId>/` (`r2.ts workspacePrefix`). Upload keys are
  chosen by the server; every read (`files/open`, `download-url`, editor assets) requires the key
  to start with the caller's workspace prefix; attachment rows refuse keys outside it
  (`model.ts`, `work_item_attachment`); the only deletes are by that prefix (workspace delete,
  orphan clean-up) or `users/<own id>/` (account delete, replaced profile images).

Roles: guest 5, member 15, admin 20; instance admin is `users.is_instance_admin`.

## Gaps found and fixed in this change

Each has a failing-first test in `apps/edge/test/tenant-boundaries.test.ts`. SCIM (gap 4) has since moved to Incursion Pro, with its routes and test.

| #   | Route                                                               | Gap                                                                                                                                                                                                                                                 | Fix                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `GET /api/workspaces/:slug/agile-hooks/:id/secret`                  | Only checked that the caller _made_ the connection, not that they still belong to the workspace: a removed member kept reading the signing secret.                                                                                                  | `hookOwner` returns the creator only while they are an admin of the connection's project, which is also what deliveries need (`hooks.ts`).                                                                                                                                                                                        |
| 2   | `PUT /api/workspaces/:slug/agile-hooks/:id/slack-url`               | Same: a removed member could point the Slack connection at their own channel, and the workspace kept posting its project's changes there.                                                                                                           | `setSlackWebhook` uses `hookOwner`, so the same rule applies.                                                                                                                                                                                                                                                                     |
| 3   | `POST /api/ownership/accept`                                        | Checked the token and the account, not that the account was still an admin. An admin removed after the offer could accept, which left the workspace owned by a non-member, so no one inside it could transfer it again.                             | `acceptOwnershipTransfer` requires an admin row in the member index (`new_owner_must_be_admin`).                                                                                                                                                                                                                                  |
| 4   | `/api/scim/v2/:workspaceId/Users/:userId` (GET, PATCH, PUT, DELETE) | A workspace's SCIM token could act on **any account on the instance** by its id: read its email and name, add it to the workspace, and on DELETE or deactivation **revoke all its sessions**, even if that account never belonged to the workspace. | `scimStatus` (workspace object): the directory sees only current members and people its own SCIM log names (`security_events`, actor `scim`). Anyone else gets 404. Sessions are revoked only when a current member is deactivated. Provisioning someone as inactive is now logged too, so the directory can activate them later. |

## Every route

✅ checked and holds · 🔧 fixed · — not applicable.
"DO" = the `WorkspaceDO` method checks it; "route" = `index.ts` checks it.

### Public and sign-in

| Route                                                                          | Auth                                                                          | Workspace | Role                     | IDs / keys                                                                                            | Verdict |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | --------- | ------------------------ | ----------------------------------------------------------------------------------------------------- | ------- |
| `GET /api/health`, `/api/auth/config`, `/api/source`, `/.well-known/jwks.json` | none, by design                                                               | —         | —                        | —                                                                                                     | ✅      |
| `POST /api/auth/signup`, `/login`, `/magic-link`, `/magic-link/verify`         | none, by design (rate limited in AuthDO)                                      | —         | —                        | Accepting invitations runs `addMember(invitedBy)`, which re-checks that the inviter is still an admin | ✅      |
| `GET /.well-known/oauth-*`, `POST /api/oauth/register`                         | none, by design: they describe the server and store nothing                   | —         | —                        | —                                                                                                     | ✅      |
| `POST /api/oauth/token`, `/api/oauth/revoke`                                   | the code or refresh token itself, with its PKCE verifier and client id        | —         | —                        | The token stays the person's who approved it                                                          | ✅      |
| `GET /api/auth/{google,github,gitlab}/start`, `/callback`                      | state cookie; `purpose=gmail` needs instance admin on both start and callback | —         | instance admin for Gmail | —                                                                                                     | ✅      |

### Account (the caller's own data)

| Route                                                                                                              | Auth          | Workspace                                   | Role | IDs / keys                                                                                                                                    | Verdict      |
| ------------------------------------------------------------------------------------------------------------------ | ------------- | ------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `GET/POST/DELETE /api/auth/sessions…`, `POST /api/auth/password`, `/api/users/api-tokens…`, `DELETE /api/users/me` | session only  | —                                           | —    | AuthDO filters by `user.id` (`revokeSession(user.id, id)`, `deleteApiToken(user.id, id)`)                                                     | ✅           |
| `GET/POST /api/oauth/authorize`, `GET /api/connect/{slack,discord}/start`, `/callback`                             | session only  | —                                           | —    | approves for `user.id` only; a connection's address goes back to the person's own page, which adds it through the usual project admin check   | ✅           |
| `GET /api/auth/me`, `/api/auth/email-preferences`, `/api/users/me/data/:key`, `PATCH /api/users/me/name`           | any           | —                                           | —    | own `user.id` only; rename fans out to `listWorkspaces(user.id)`                                                                              | ✅           |
| `PUT/PATCH /api/users/me/images`                                                                                   | any           | —                                           | —    | key `users/<own id>/…`; `setUserImages` accepts only `/api/users/images/<own id>/` URLs, so replaced-file deletes stay in the caller's folder | ✅           |
| `GET /api/users/images/:userId/:kind/:file`                                                                        | any signed-in | —                                           | —    | Any signed-in person can see any profile picture (by design: teammates' faces); ids and file names are random UUIDs                           | ✅ by design |
| `POST /api/auth/logout`                                                                                            | optional      | —                                           | —    | —                                                                                                                                             | ✅           |
| `POST /api/feedback`                                                                                               | any           | slug stored as a label only, never resolved | —    | —                                                                                                                                             | ✅           |

### Workspaces and membership

| Route                                                                      | Auth             | Workspace                                                                                                                   | Role                                                   | IDs / keys                                                  | Verdict |
| -------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------- | ------- |
| `GET /api/workspaces`, `GET /api/v1/workspaces`                            | any              | the caller's own list (`listWorkspaces(user.id)`)                                                                           | —                                                      | —                                                           | ✅      |
| `POST /api/workspaces`                                                     | any              | new                                                                                                                         | creator becomes admin                                  | reserved slugs refused                                      | ✅      |
| `GET /api/workspaces/:slug`, `GET /api/v1/workspaces/:slug`                | any              | DO `info`                                                                                                                   | member                                                 | —                                                           | ✅      |
| `PATCH /api/workspaces/:slug`                                              | any              | route `roleFor`                                                                                                             | admin                                                  | logo must be under `/api/assets/v2/workspaces/<this slug>/` | ✅      |
| `DELETE /api/workspaces/:slug`                                             | any              | DO `deleteWorkspace`                                                                                                        | admin                                                  | deletes `ws/<id>/` only                                     | ✅      |
| `GET /api/workspaces/:slug/members`, `GET /api/v1/…/members`               | any              | DO `listMembers`                                                                                                            | member (emails hidden from guests)                     | —                                                           | ✅      |
| `POST /api/workspaces/:slug/members`                                       | any              | route `roleFor` before the email lookup                                                                                     | admin; role ≤ own (DO)                                 | —                                                           | ✅      |
| `PATCH/DELETE /api/workspaces/:slug/members/:userId`                       | any              | DO                                                                                                                          | admin; not self; not above own                         | target must be a member (404)                               | ✅      |
| `POST /api/workspaces/:slug/leave`                                         | any              | DO                                                                                                                          | member; not the last admin                             | —                                                           | ✅      |
| `POST/GET/PATCH/DELETE /api/workspaces/:slug/invites…`                     | any              | `requireWorkspaceAdmin`                                                                                                     | admin                                                  | AuthDO filters invitations by `workspace_id`                | ✅      |
| `GET /api/users/me/joinable-workspaces`, `POST /api/workspaces/:slug/join` | session for join | AuthDO `canJoinByDomain`                                                                                                    | proved email + approved domain                         | —                                                           | ✅      |
| `GET/PUT /api/workspaces/:slug/domains`                                    | any              | `requireWorkspaceAdmin`                                                                                                     | admin                                                  | —                                                           | 🔧 A    |
| `GET/POST/DELETE /api/workspaces/:slug/ownership`                          | any              | `requireWorkspaceAdmin` + AuthDO owner check                                                                                | owner (admin) to offer/cancel; new owner must be admin | —                                                           | ✅      |
| `POST /api/ownership/accept`                                               | any              | from the token                                                                                                              | token's account, still an admin                        | —                                                           | 🔧 3    |
| `GET/POST /api/workspaces/:slug/labels/everywhere`                         | any              | `requireWorkspaceAdmin`                                                                                                     | admin                                                  | —                                                           | ✅      |
| `GET /api/workspaces/:slug/insights`                                       | any              | DO `insights`                                                                                                               | member; `?project=` must be one the caller sees        | —                                                           | ✅      |
| `GET /api/workspaces/:slug/snapshot`                                       | any              | DO `snapshot`                                                                                                               | member; rows filtered per caller (`snapshotFor`)       | —                                                           | ✅      |
| `GET /api/workspaces/:slug/ws` (sync socket)                               | any              | DO `fetch` re-checks `roleOf`; every message re-checks; identity header is built by the Worker, never taken from the client | member                                                 | each op through `sync/model.ts`                             | ✅      |
| `GET /collaboration` (doc socket)                                          | any              | as above, `?workspaceSlug=`                                                                                                 | member, then `pageAccess` per doc                      | —                                                           | ✅      |

### Projects, items and planning (app routes)

| Route                                                             | Auth                                       | Workspace                                                                           | Role                                                                               | IDs / keys                                                               | Verdict |
| ----------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------- |
| `…/projects/:projectId/inbound` GET/POST/DELETE                   | any                                        | DO                                                                                  | project admin or workspace admin                                                   | `isId`                                                                   | ✅      |
| `POST /api/inbound/:workspaceId/:projectId/:token`, email to it   | secret token (28 hex, compared as SHA-256) | from the address                                                                    | items are made as the token's creator, so a creator who left can't create anything | —                                                                        | ✅      |
| `…/projects/:projectId/templates…`                                | any                                        | DO                                                                                  | project role; members+ to save/delete                                              | template must belong to that project                                     | ✅      |
| `/api/workspaces/:slug/initiatives…` (incl. updates, milestones)  | any                                        | DO                                                                                  | workspace member+ (not guests); delete: creator or admin                           | milestones scoped by initiative id                                       | ✅      |
| `…/work-items/:itemId/description-versions[/:versionId]`          | any                                        | DO `canSeeItem`                                                                     | can see the item                                                                   | version scoped by item                                                   | ✅      |
| `…/projects/:projectId/publish` GET/POST/PATCH/DELETE, `…/export` | any                                        | DO `canPublish`                                                                     | project admin or workspace admin                                                   | export holds only that project's rows; members only those in the project | ✅      |
| `…/projects/:projectId/automation-runs`                           | any                                        | DO                                                                                  | project member+                                                                    | —                                                                        | ✅      |
| `…/pages/:pageId/content` GET/PUT, `…/versions…`, `…/restore`     | any                                        | DO `pageAccess`                                                                     | read by visibility; write needs member+ and edit access                            | versions scoped by page                                                  | ✅      |
| `…/agile-hooks/:id/secret`                                        | session                                    | DO `hookOwner`                                                                      | creator, still project admin                                                       | —                                                                        | 🔧 1    |
| `…/agile-hooks/:id/slack-url`                                     | session                                    | DO `setSlackWebhook`                                                                | creator, still project admin                                                       | —                                                                        | 🔧 2    |
| `POST /api/agile-hooks/:workspaceId/:integrationId`               | HMAC with a secret derived from both ids   | from the address                                                                    | changes applied as the creator, only while still a project admin (`hooks.ts`)      | —                                                                        | ✅      |
| `/api/workspaces/:slug/webhooks…`                                 | any                                        | `requireWorkspaceAdmin` (the DO methods take no actor; the route is the only guard) | admin                                                                              | rows are in this workspace's DB                                          | ✅      |

### Files

| Route                                            | Auth                               | Workspace        | Role                                   | IDs / keys                                         | Verdict |
| ------------------------------------------------ | ---------------------------------- | ---------------- | -------------------------------------- | -------------------------------------------------- | ------- |
| `POST …/files/upload-url`, `PUT …/files/upload`  | any                                | DO `checkUpload` | member+ (not guests)                   | server-chosen key under `ws/<id>/`                 | ✅      |
| `GET …/files/download-url`, `GET …/files/open`   | any                                | DO `canOpenFile` | member; attachments as their work item | key must start with `ws/<this id>/`                | 🔧 B    |
| `GET /api/assets/v2/workspaces/:slug/…/:assetId` | any                                | DO `info`        | member                                 | decoded key must start with `ws/<this id>/editor/` | ✅      |
| `GET /api/exports/:workspaceId/:token`           | 32-hex token from the export email | from the address | —                                      | expires after 7 days                               | ✅      |

### REST v1 and MCP

| Route                                                                                                                          | Auth                                             | Workspace                                                                              | Role                                                                                                                                                             | IDs / keys                                                                   | Verdict                                            |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------- |
| `GET /api/v1/…/projects[/:id]`, `/work-items`, `/issues`, `/comments`, `/states`, `/labels`, `/cycles`, `/modules`, `/members` | any (API tokens too)                             | `rest.ts` re-reads `roleOf`                                                            | member; project visibility; guests see only their own items unless allowed                                                                                       | item looked up within the project                                            | ✅                                                 |
| `POST/PATCH/DELETE` on the same                                                                                                | any                                              | `restSubmitOp` → sync engine                                                           | per entity (`model.ts`)                                                                                                                                          | `resolveProjectId` finds nothing for non-members                             | 🔧 C                                               |
| `PATCH/DELETE …/comments/:id`, `…/labels/:id`, `…/cycles/:id`, `…/modules/:id`                                                 | any                                              | sync engine                                                                            | per entity, against the row's own project                                                                                                                        | `restRowId`: the row must be in the path's project (and work item)           | 🔧 D                                               |
| `POST /api/v1/mcp`, `POST /api/v1/mcp/readonly`                                                                                | any (API tokens, and tools signed in with OAuth) | `mcp/handler.ts` resolves `workspace_slug`; reads in `mcp-queries.ts` re-read `roleOf` | as the app: reads check project visibility, guests see only their own items unless allowed; writes per entity (`model.ts`); initiatives and goals not for guests | items, pages and goals are looked up, then checked against their own project | ✅ (refusals per tool in `test/mcp-tools.test.ts`) |

### Public pages

| Route                                                   | Auth                                                                | Workspace                | Role | IDs / keys                                                                                                                             | Verdict |
| ------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------ | ---- | -------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `GET /spaces/issues/:anchor[/:key]`, `/spaces/discover` | none, by design                                                     | from the anchor (32 hex) | —    | the item must be in the published project (the board shows no descriptions, comments or people; one item's page shows its description) | ✅      |
| `POST /spaces/like/:anchor`, `/spaces/contact/:anchor`  | like: signed in; contact: none (Origin check, honeypot, rate limit) | from the anchor          | —    | admin addresses never shown                                                                                                            | ✅      |

### Instance admin

| Route                                                                                                                                                                                 | Auth                                                      | Workspace                                           | Role           | IDs / keys                                                | Verdict |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------- | -------------- | --------------------------------------------------------- | ------- |
| `/api/admin/workspaces/:slug/backup`, `/backups`, `/restore`; `/api/admin/auth/backup`, `/restore`; `/restore-test`, `/alerts/test`, `/feedback`, `/safety-nets`, `/discover/:anchor` | session only (`requireInstanceAdmin`; API tokens refused) | by slug, on purpose: operators act on any workspace | instance admin | backup keys built from the resolved id and a checked date | ✅      |

## Low findings, fixed later

Tests for A are in `apps/edge/test/domains-sessions.test.ts`; the rest are in
`apps/edge/test/tenant-boundaries.test.ts`.

- **A. Approved domains were not verified.** An admin could approve any company's domain, and people
  there would see the workspace and could join it. An admin can now add only the domain of their own
  address, in a session that proved it (email link, Google or SSO). Domains approved before this rule
  stay until an admin removes them.
- **B. Files were workspace-wide.** Any member (guests too) who had a file's key could open it, even
  if it was attached to a project they cannot see. `canOpenFile` now follows the attachment's work
  item, and a file attached to nothing is not served. Images inside documents have no row to follow,
  so any member who has the key can still open them.
- **C. Existence before membership in REST v1 writes.** Someone outside the workspace could learn
  whether a project identifier (for example `SEC`) or an item number exists (404 vs 403).
  `resolveProjectId` now finds nothing for them. A workspace slug's existence is still visible on
  every route (404 `workspace_not_found`), which is accepted.
- **D. Path ids not compared on REST v1 updates of comments, labels, cycles and modules.**
  `restRowId` now answers 404 unless the row is in the path's project and, for a comment, on the
  path's work item.

## Not checked

- The per-entity rules inside `workspace/sync/model.ts` (`authorize`) beyond work items,
  attachments and links: the existing per-entity suites (`agile*.test.ts`, `boards.test.ts`, …)
  cover them; this audit did not re-read each case.
- `snapshotFor` (which rows each person's snapshot contains) and `insights` content beyond the
  membership and project checks above.
- Self-hosted (workerd) differences: none expected, since the same Worker and Durable Objects run
  there, but not tested separately.
