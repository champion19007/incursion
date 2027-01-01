# Architecture

How Incursion works, for people changing it. Where to find each part of the code is in
[AGENTS.md](../AGENTS.md); running it is in [operations.md](operations.md).

```
browser ── web app (static files) ────────────────────────────┐
   │  /api/* (HTTPS, session cookie) and one WebSocket         │ same origin
   └── Worker (routing and checks, keeps no state)
          ├── AuthDO       one, global: accounts, sessions, the list of workspaces
          ├── WorkspaceDO  one per workspace: all its data in its own SQLite database
          └── R2           uploaded files and backups, reached through signed links
```

The self-hosted image runs the same Worker on `workerd`, with files on disk instead of R2.

## The local copy

The web app keeps a copy of the workspace in the browser, so screens open and change at once.

- `apps/web/core/edge/sync.worker.ts` owns that copy: SQLite in the browser's private file storage,
  inside a Web Worker. One tab holds the file; other tabs keep theirs in memory.
- Screens call `/api/...` as usual. `apps/web/core/edge/adapter.ts` answers those calls in the
  browser: reads come from the copy, writes become operations sent to the server.
- The copy holds only what the person may see, so searching it cannot leak anything.
- Signing out deletes it.

## Operations

Every change is an operation: `{id, clientId, type, entity, entityId, fields, ts}`
(`packages/edge-sync/src/types.ts`). `id` makes a resend harmless, and `fields` carries only what
changed.

The workspace object commits each one in a single transaction (`apps/edge/src/workspace/sync/`):

1. Check the fields against the allowed list, and the person's permissions.
2. Apply the change and everything that follows from it, then add it to the log with the next number.
3. Send the sender an `ack`, or a `reject` with the reason, and send the change to everyone else who
   may see it.

- **Conflicts:** the last write wins, field by field, in the server's order.
- **Offline:** edits wait in the browser's `pending_ops` table and go out on reconnecting. A refused
  edit is undone, and the app says why.
- **Same code on both sides:** `applyCommitted()` in `packages/edge-sync` applies an operation in the
  server and in every browser, so the copies cannot drift apart.
- **When edits are pending** and the server's state changes, the browser rebuilds its view from the
  confirmed rows plus the pending edits. That is simple and always right; make it smarter only if a
  very large workspace shows it to be slow.

## The protocol

One WebSocket per tab carries JSON messages (`apps/edge/src/workspace/protocol.ts`). The browser says
`hello` with the last number it has seen, and `welcome` says how it catches up:

| `catchUp`  | When                                            | What follows                              |
| ---------- | ----------------------------------------------- | ----------------------------------------- |
| `none`     | It is up to date                                | Nothing                                   |
| `ops`      | It missed some changes                          | Those changes, then `caught_up`           |
| `snapshot` | It is new, or too far behind the 30 days of log | It loads `/api/workspaces/:slug/snapshot` |

`resync` tells a browser that what it may see has changed, so it loads a snapshot again. `reload`
tells a page with older code to reload itself.

**The operation format is frozen.** Tabs opened before a release keep using it. New entities and new
optional fields are fine; changing or removing what is there is not.

## Databases

Each Durable Object upgrades its own database when it starts, in a transaction that rolls back on
failure. Migrations are only ever added. Older code refuses to open a newer database.

## Permissions

The server decides, inside the workspace object, for every operation
(`apps/edge/src/workspace/permissions.ts` and `sync/`). The web app hides what a person cannot do, but
nothing relies on that. Each rule has a test in `apps/edge/test/`.
