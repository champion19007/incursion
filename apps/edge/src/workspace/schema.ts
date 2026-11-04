// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import type { TMigration } from "../sql";

/**
 * Schema of each workspace Durable Object's SQLite database.
 * Append new migrations with the next version number; never edit a released one.
 * The current version is stored in `_meta.schema_version` and sent to clients on connect.
 */
export const WORKSPACE_MIGRATIONS: readonly TMigration[] = [
  {
    version: 1,
    name: "workspace and members",
    up: (sql) => {
      sql.exec(`
        CREATE TABLE workspace (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          id TEXT NOT NULL,
          slug TEXT NOT NULL,
          name TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          created_at INTEGER NOT NULL
        ) STRICT;

        CREATE TABLE members (
          user_id TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          display_name TEXT NOT NULL,
          role INTEGER NOT NULL CHECK (role IN (5, 15, 20)),
          joined_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        ) STRICT;
      `);
    },
  },
];

export const WORKSPACE_SCHEMA_VERSION = WORKSPACE_MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0);
