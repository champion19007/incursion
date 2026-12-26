// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { TMigration } from "../sql";

/** Schema of the single global AuthDO ("global"). Append new migrations; never edit old ones. */
export const AUTH_MIGRATIONS: readonly TMigration[] = [
  {
    version: 1,
    name: "users, sessions, magic links, workspace registry and membership index",
    up: (sql) => {
      sql.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          password_hash TEXT,
          is_instance_admin INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          method TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          revoked_at INTEGER
        ) STRICT;
        CREATE INDEX sessions_user ON sessions(user_id);

        CREATE TABLE magic_links (
          token_hash TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          used_at INTEGER
        ) STRICT;
        CREATE INDEX magic_links_email ON magic_links(email, created_at);

        CREATE TABLE login_failures (
          email TEXT PRIMARY KEY,
          failures INTEGER NOT NULL,
          window_start INTEGER NOT NULL,
          locked_until INTEGER NOT NULL DEFAULT 0
        ) STRICT;

        CREATE TABLE workspaces (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          created_at INTEGER NOT NULL
        ) STRICT;

        -- Read-only index of workspace membership for listing a user's workspaces.
        -- The workspace's own Durable Object is the source of truth and pushes updates here.
        CREATE TABLE workspace_members (
          workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          role INTEGER NOT NULL,
          PRIMARY KEY (workspace_id, user_id)
        ) STRICT;
        CREATE INDEX workspace_members_user ON workspace_members(user_id);

        -- Messages captured instead of sent when MAIL_MODE=capture (tests only).
        CREATE TABLE outbox (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recipient TEXT NOT NULL,
          subject TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 2,
    name: "fixed-window rate-limit counters (per client IP, daily email cap)",
    up: (sql) => {
      sql.exec(`
        CREATE TABLE rate_limits (
          key TEXT PRIMARY KEY,
          window_start INTEGER NOT NULL,
          count INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 3,
    name: "personal API tokens (stored as SHA-256 hashes only)",
    up: (sql) => {
      sql.exec(`
        CREATE TABLE api_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          label TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          expires_at INTEGER,
          last_used_at INTEGER
        ) STRICT;
        CREATE INDEX api_tokens_user ON api_tokens(user_id);
      `);
    },
  },
  {
    version: 4,
    name: "email notification preferences",
    up: (sql) => {
      sql.exec(`
        -- One row per person who changed a setting; everyone else gets every kind.
        CREATE TABLE email_preferences (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          property_change INTEGER NOT NULL DEFAULT 1,
          state_change INTEGER NOT NULL DEFAULT 1,
          comment INTEGER NOT NULL DEFAULT 1,
          mention INTEGER NOT NULL DEFAULT 1,
          issue_completed INTEGER NOT NULL DEFAULT 1
        ) STRICT;
      `);
    },
  },
  {
    version: 5,
    name: "R2 usage under the free amounts",
    up: (sql) => {
      sql.exec(`
        -- One row: bytes in the bucket (recounted daily) and writes counted this month.
        CREATE TABLE r2_usage (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          stored_bytes INTEGER NOT NULL,
          month TEXT NOT NULL,
          writes INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 6,
    name: "Gmail sender",
    up: (sql) => {
      sql.exec(`
        -- One row: the Gmail account app email is sent from, and its refresh token encrypted with a
        -- key derived from SESSION_SECRET (seal.ts), so a backup holds nothing usable.
        CREATE TABLE gmail_sender (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          email TEXT NOT NULL,
          refresh_token TEXT NOT NULL,
          connected_by TEXT NOT NULL,
          connected_at INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 7,
    name: "personal data and email invitations",
    up: (sql) => {
      sql.exec(`
        -- One person's own things that follow them across devices: quick links, stickies, drafts,
        -- recently visited items. A JSON value per key; only its owner reads or writes it.
        CREATE TABLE user_data (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, key)
        ) STRICT;

        -- An invitation to a workspace for an address with no account yet. Signing up with that
        -- address (allowed even when sign-up is closed) joins the workspace.
        CREATE TABLE invitations (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          email TEXT NOT NULL,
          role INTEGER NOT NULL CHECK (role IN (5, 15, 20)),
          invited_by TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          UNIQUE (workspace_id, email)
        ) STRICT;
        CREATE INDEX invitations_email ON invitations(email);
      `);
    },
  },
  {
    version: 8,
    name: "profile pictures and covers",
    up: (sql) => {
      sql.exec(`
        -- Addresses of the person's own uploaded images (/api/users/images/<user id>/...), or ''.
        ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';
        ALTER TABLE users ADD COLUMN cover_url TEXT NOT NULL DEFAULT '';
      `);
    },
  },
  {
    version: 9,
    name: "workspace logos",
    up: (sql) => {
      // The workspace's own uploaded image (/api/assets/v2/workspaces/<slug>/...), or ''.
      sql.exec("ALTER TABLE workspaces ADD COLUMN logo_url TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 10,
    name: "public page addresses",
    up: (sql) => {
      sql.exec(`
        -- Which workspace holds a published project's public page (/spaces/issues/<anchor>), so
        -- the page is found without signing in. The workspace object decides what it shows.
        CREATE TABLE public_anchors (
          anchor TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          project_id TEXT NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 11,
    name: "feedback",
    up: (sql) => {
      sql.exec(`
        -- Bug reports, ideas and questions sent from the app's help menu. Instance admins read
        -- them; they go with the account that sent them.
        CREATE TABLE feedback (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('bug', 'idea', 'question', 'other')),
          message TEXT NOT NULL,
          page TEXT NOT NULL DEFAULT '',
          workspace_slug TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL
        ) STRICT;
        CREATE INDEX feedback_created ON feedback(created_at DESC);
      `);
    },
  },
  {
    version: 12,
    name: "ownership transfers",
    up: (sql) => {
      sql.exec(`
        -- A workspace owner handing the workspace to another admin, waiting for them to accept
        -- with the emailed link (only the token's hash is kept). One at a time per workspace.
        CREATE TABLE ownership_transfers (
          workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
          from_user TEXT NOT NULL,
          to_user TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 13,
    name: "discover and likes",
    up: (sql) => {
      sql.exec(`
        -- Published projects their admins chose to list on Discover (/spaces/discover), as each
        -- workspace last reported them. They go when the page is unpublished.
        CREATE TABLE public_directory (
          anchor TEXT PRIMARY KEY REFERENCES public_anchors(anchor) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          looking_for_people INTEGER NOT NULL DEFAULT 0,
          looking_note TEXT NOT NULL DEFAULT '',
          featured INTEGER NOT NULL DEFAULT 0,
          activity INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL
        ) STRICT;
        -- Signed-in people's likes of public projects ("fans"), one per person per project.
        CREATE TABLE project_likes (
          anchor TEXT NOT NULL REFERENCES public_anchors(anchor) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (anchor, user_id)
        ) STRICT;
      `);
    },
  },
  {
    version: 14,
    name: "approved domains and session devices",
    up: (sql) => {
      sql.exec(`
        -- Workspace settings > Security: people whose verified email is at one of these domains
        -- may join without an invitation.
        CREATE TABLE workspace_domains (
          workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          domain TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (workspace_id, domain)
        ) STRICT;
        CREATE INDEX workspace_domains_domain ON workspace_domains(domain);
        -- Profile > Security lists sessions by the browser they were made in.
        ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';
      `);
    },
  },
  {
    version: 15,
    name: "single sign-on and SCIM",
    up: (sql) => {
      sql.exec(`
        -- A workspace's OpenID Connect provider, for the people at its approved email domains. The
        -- client secret is sealed (seal.ts). Enforced: those people sign in only through it.
        CREATE TABLE sso_connections (
          workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
          issuer TEXT NOT NULL,
          client_id TEXT NOT NULL,
          client_secret TEXT NOT NULL,
          enforced INTEGER NOT NULL DEFAULT 0 CHECK (enforced IN (0, 1)),
          updated_by TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        ) STRICT;
        -- The bearer token a directory (Okta, Entra ID) provisions people with (its hash only).
        CREATE TABLE scim_tokens (
          workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL,
          created_at INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 16,
    name: "workspace mode",
    up: (sql) => {
      // Settings > General: how much of the app the workspace shows. "startup" is lean like Linear,
      // "enterprise" is complete like Jira, "combined" (everyone today) shows both.
      sql.exec(`
        ALTER TABLE workspaces ADD COLUMN mode TEXT NOT NULL DEFAULT 'combined'
          CHECK (mode IN ('startup', 'combined', 'enterprise'));
      `);
    },
  },
  {
    version: 17,
    name: "recent errors",
    up: (sql) => {
      // The newest unexpected server errors, redacted, for the admin diagnostics (ops/diagnostics.ts).
      sql.exec(`
        CREATE TABLE recent_errors (
          id INTEGER PRIMARY KEY,
          at INTEGER NOT NULL,
          path TEXT NOT NULL,
          message TEXT NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 18,
    name: "instance settings and workspace storage",
    up: (sql) => {
      sql.exec(`
        -- Instance admin guardrails (one row, absent until first saved): who may create
        -- workspaces, and an optional cap on each workspace's stored files (NULL = no cap).
        CREATE TABLE instance_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          workspace_creation TEXT NOT NULL DEFAULT 'everyone' CHECK (workspace_creation IN ('everyone', 'admins')),
          attachment_cap_mb INTEGER CHECK (attachment_cap_mb > 0)
        ) STRICT;

        -- Bytes each workspace has stored: counted on upload, reset from the bucket by the
        -- daily recount (ops/scheduled.ts), which is also where deletions are seen.
        ALTER TABLE workspaces ADD COLUMN stored_bytes INTEGER NOT NULL DEFAULT 0;
      `);
    },
  },
  {
    version: 19,
    name: "personal AI keys",
    up: (sql) => {
      // A person's own keys for the AI agent, one per company (agent/providers.ts). The key is sealed
      // (seal.ts); hint is its last characters, to tell keys apart.
      sql.exec(`
        CREATE TABLE ai_keys (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          sealed_key TEXT NOT NULL,
          hint TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, provider)
        ) STRICT;
      `);
    },
  },
  {
    version: 20,
    name: "accounts only their inbox could open",
    up: (sql) => {
      // 1 when the account was created without a password (email link, Google, GitHub, GitLab), so nobody
      // but the address's owner has ever been in it. Accounts that have a password now may not be.
      sql.exec(`
        ALTER TABLE users ADD COLUMN born_verified INTEGER NOT NULL DEFAULT 0;
        UPDATE users SET born_verified = 1 WHERE password_hash IS NULL;
      `);
    },
  },
  {
    version: 21,
    name: "apps signed in with OAuth",
    up: (sql) => {
      // An app a person approved (oauth.ts) is a token of theirs with client_id set. Its token is replaced
      // on every refresh; the refresh token before the current one still works for a moment
      // (refreshed_at), because an answer can get lost on the way.
      sql.exec(`
        ALTER TABLE api_tokens ADD COLUMN client_id TEXT;
        ALTER TABLE api_tokens ADD COLUMN scope TEXT;
        ALTER TABLE api_tokens ADD COLUMN refresh_hash TEXT;
        ALTER TABLE api_tokens ADD COLUMN last_refresh_hash TEXT;
        ALTER TABLE api_tokens ADD COLUMN refreshed_at INTEGER;

        -- An approval on its way to the app, exchanged once for a token.
        CREATE TABLE oauth_codes (
          code_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          client_id TEXT NOT NULL,
          client_name TEXT NOT NULL,
          redirect_uri TEXT NOT NULL,
          challenge TEXT NOT NULL,
          scope TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 22,
    name: "two-factor sign-in",
    up: (sql) => {
      // A row while a person has it on (totp.ts). The key is sealed (seal.ts); last_step is the time step
      // of the newest code used, so a code works once. Of the recovery codes only hashes are kept.
      sql.exec(`
        CREATE TABLE two_factor (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          sealed_key TEXT NOT NULL,
          last_step INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE recovery_codes (
          user_id TEXT NOT NULL REFERENCES two_factor(user_id) ON DELETE CASCADE,
          code_hash TEXT NOT NULL,
          PRIMARY KEY (user_id, code_hash)
        ) STRICT;
      `);
    },
  },
  {
    version: 23,
    name: "push subscriptions",
    up: (sql) => {
      // Where to push to one browser (auth/push.ts). A browser is a session, so signing out there, or
      // deleting the account, removes it.
      sql.exec(`
        CREATE TABLE push_subscriptions (
          session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL
        ) STRICT;
      `);
    },
  },
  {
    version: 24,
    name: "proved domains and access rules",
    up: (sql) => {
      // A domain a workspace proved by a DNS record: only then may its single sign-on or directory
      // vouch for addresses there. access_rules marks a workspace whose rules (src/pro.ts) must be asked.
      sql.exec(`
        CREATE TABLE domain_proofs (
          workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          domain TEXT NOT NULL,
          proved_at INTEGER NOT NULL,
          PRIMARY KEY (workspace_id, domain)
        ) STRICT;
        CREATE INDEX domain_proofs_domain ON domain_proofs(domain);
        ALTER TABLE workspaces ADD COLUMN access_rules INTEGER NOT NULL DEFAULT 0;
      `);
    },
  },
];
