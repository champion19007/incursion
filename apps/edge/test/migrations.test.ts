// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { AUTH_MIGRATIONS } from "../src/auth/schema";
import { authStub, workspaceStub } from "../src/auth/stub";
import { migrate, readSchemaVersion, type TMigration } from "../src/sql";
import { WORKSPACE_MIGRATIONS, WORKSPACE_SCHEMA_VERSION } from "../src/workspace/schema";
import { dropOrphanContents } from "../src/workspace/pages";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

// A hypothetical next migration, one past the real latest version.
const NEXT = WORKSPACE_SCHEMA_VERSION + 1;
const v2: TMigration = {
  version: NEXT,
  name: "example column",
  up: (sql) => sql.exec("ALTER TABLE members ADD COLUMN nickname TEXT"),
};

/** Tables and their columns, ignoring SQLite's and Cloudflare's own. */
const shape = (sql: SqlStorage) => {
  const tables = sql
    .exec<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name"
    )
    .toArray();
  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      sql
        .exec<{ name: string }>(`PRAGMA table_info("${name}")`)
        .toArray()
        .map((c) => c.name)
        .toSorted(),
    ])
  );
};

/** Drops every table, view and trigger, leaving an empty database (a fresh one is already migrated). */
const empty = (sql: SqlStorage) => {
  sql.exec("PRAGMA foreign_keys = OFF");
  for (let pass = 0; pass < 10; pass++) {
    const left = sql
      .exec<{ name: string; type: string }>(
        "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
      )
      .toArray();
    if (left.length === 0) return;
    for (const { name, type } of left) {
      try {
        sql.exec(`DROP ${type === "view" ? "VIEW" : "TABLE"} IF EXISTS "${name}"`);
      } catch {
        // A full-text index's own table: gone once the index itself is dropped.
      }
    }
  }
  throw new Error("could not empty the database");
};

describe("upgrading a database from its first version", () => {
  // Every migration is kept, so a database untouched since the first release still upgrades.
  for (const [label, migrations, stubFor] of [
    ["workspace", WORKSPACE_MIGRATIONS, () => workspaceStub(env, crypto.randomUUID())],
    ["auth", AUTH_MIGRATIONS, () => authStub(env)],
  ] as const) {
    it(`brings a version-1 ${label} database to the same shape as a new one`, async () => {
      const fresh = await runInDurableObject(stubFor(), (_instance, state) => shape(state.storage.sql));
      // Emptied and rebuilt in a throwaway object: the shared auth object stays as it is.
      await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
        empty(state.storage.sql);
        expect(migrate(state.storage, migrations.slice(0, 1))).toBe(migrations[0]!.version);
        const latest = Math.max(...migrations.map((m) => m.version));
        expect(migrate(state.storage, migrations)).toBe(latest);
        const upgraded = shape(state.storage.sql);
        delete upgraded._meta;
        const expected = { ...fresh };
        delete expected._meta;
        expect(upgraded).toEqual(expected);
      });
    });
  }
});

describe("schema versions and migrations", () => {
  it("records the schema version in every workspace database", async () => {
    const stub = workspaceStub(env, crypto.randomUUID());
    const version = await runInDurableObject(stub, (_instance, state) => readSchemaVersion(state.storage.sql));
    expect(version).toBe(WORKSPACE_SCHEMA_VERSION);
  });

  it("records the schema version in the auth database", async () => {
    const version = await runInDurableObject(authStub(env), (_instance, state) => readSchemaVersion(state.storage.sql));
    expect(version).toBe(AUTH_MIGRATIONS.length);
  });

  it("applies new migrations once, in order", async () => {
    const stub = workspaceStub(env, crypto.randomUUID());
    await runInDurableObject(stub, (_instance, state) => {
      expect(migrate(state.storage, [...WORKSPACE_MIGRATIONS, v2])).toBe(NEXT);
      expect(readSchemaVersion(state.storage.sql)).toBe(NEXT);
      // Running again is a no-op (ALTER TABLE would fail if it ran twice).
      expect(migrate(state.storage, [...WORKSPACE_MIGRATIONS, v2])).toBe(NEXT);
      const columns = state.storage.sql.exec<{ name: string }>("PRAGMA table_info(members)").toArray();
      expect(columns.map((c) => c.name)).toContain("nickname");
    });
  });

  it("rolls back a failed migration and keeps the old version", async () => {
    const stub = workspaceStub(env, crypto.randomUUID());
    const broken: TMigration = {
      version: NEXT,
      name: "broken",
      up: (sql) => {
        sql.exec("CREATE TABLE half_done (id INTEGER)");
        sql.exec("THIS IS NOT SQL");
      },
    };
    await runInDurableObject(stub, (_instance, state) => {
      expect(() => migrate(state.storage, [...WORKSPACE_MIGRATIONS, broken])).toThrow();
      expect(readSchemaVersion(state.storage.sql)).toBe(WORKSPACE_SCHEMA_VERSION);
      const tables = state.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'half_done'").toArray();
      expect(tables).toEqual([]);
    });
  });

  it("refuses to run older code against a newer database", async () => {
    const stub = workspaceStub(env, crypto.randomUUID());
    await runInDurableObject(stub, (_instance, state) => {
      migrate(state.storage, [...WORKSPACE_MIGRATIONS, v2]);
      expect(() => migrate(state.storage, WORKSPACE_MIGRATIONS)).toThrow(/newer than this code/);
    });
  });

  // Rebuilding the states table instead failed here: work items reference states, and the runtime
  // enforces foreign keys inside migrations.
  it("adds the triage flag to a database that already has work items", async () => {
    const p = await setupProject();
    await p.createItem(p.member);
    const triage = WORKSPACE_MIGRATIONS.find((m) => m.version === 24)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("ALTER TABLE states DROP COLUMN is_triage");
      state.storage.transactionSync(() => triage.up(sql));
      expect(sql.exec("SELECT count(*) AS n FROM work_items").one().n).toBe(1);
      expect(sql.exec("SELECT DISTINCT is_triage FROM states").toArray()).toEqual([{ is_triage: 0 }]);
    });
  });

  it("rebuilds provider connections for Slack without losing connections or their deliveries", async () => {
    const p = await setupProject();
    const slackMigration = WORKSPACE_MIGRATIONS.find((m) => m.version === 29)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec(
        `INSERT INTO agile_integrations (id, project_id, provider, repository, created_by, created_at, updated_at)
         VALUES ('i1', ?, 'github', 'acme/shop', 'u1', 0, 0)`,
        p.projectId
      );
      sql.exec(
        `INSERT INTO agile_deliveries (id, project_id, integration_id, event_key, event, result, created_by, created_at, updated_at)
         VALUES ('d1', ?, 'i1', 'k1', 'push', '{}', 'u1', 0, 0)`,
        p.projectId
      );
      // Run the rebuild again over existing rows (the secrets table is new in v29).
      sql.exec("DROP TABLE integration_secrets");
      state.storage.transactionSync(() => slackMigration.up(sql));
      expect(sql.exec("SELECT count(*) AS n FROM agile_deliveries").one().n).toBe(1);
      sql.exec(
        `INSERT INTO agile_integrations (id, project_id, provider, repository, created_by, created_at, updated_at)
         VALUES ('i2', ?, 'slack', 'slack', 'u1', 0, 0)`,
        p.projectId
      );
      // Deliveries still belong to their connection: deleting it removes them.
      sql.exec("DELETE FROM agile_integrations WHERE id = 'i1'");
      expect(sql.exec("SELECT count(*) AS n FROM agile_deliveries").one().n).toBe(0);
    });
  });

  it("adds security events for the audit log (workspace v49)", async () => {
    const p = await setupProject();
    await runInDurableObject(workspaceStub(env, p.workspace.id), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("INSERT INTO security_events (actor_id, action, at) VALUES ('u', 'Turned SCIM off', 1)");
      expect(sql.exec("SELECT detail FROM security_events").one().detail).toBe("");
    });
  });

  it("keeps a project's inbound address when each tool gets its own (workspace v66)", async () => {
    const p = await setupProject();
    const hooks = (version: number) => WORKSPACE_MIGRATIONS.find((m) => m.version === version)!;
    await runInDurableObject(workspaceStub(env, p.workspace.id), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE inbound_hooks");
      hooks(48).up(sql);
      sql.exec(
        "INSERT INTO inbound_hooks (project_id, token_hash, created_by, created_at, window_count) VALUES (?, 'h', 'u', 5, 3)",
        p.projectId
      );
      hooks(66).up(sql);
      expect(
        sql.exec("SELECT tool, token_hash, created_by, created_at, window_count FROM inbound_hooks").one()
      ).toEqual({
        tool: "",
        token_hash: "h",
        created_by: "u",
        created_at: 5,
        window_count: 3,
      });
    });
  });

  it("adds inbound webhooks that go with their project (workspace v48)", async () => {
    const p = await setupProject();
    await runInDurableObject(workspaceStub(env, p.workspace.id), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec(
        "INSERT INTO inbound_hooks (project_id, token_hash, created_by, created_at) VALUES (?, 'h', 'u', 0)",
        p.projectId
      );
      expect(sql.exec("SELECT window_count FROM inbound_hooks").one().window_count).toBe(0);
      sql.exec("DELETE FROM inbound_hooks");
    });
  });

  it("adds work item templates that go with their project (workspace v47)", async () => {
    const p = await setupProject();
    await runInDurableObject(workspaceStub(env, p.workspace.id), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec(
        "INSERT INTO work_item_templates (id, project_id, name, created_by, created_at, updated_at) VALUES ('t1', ?, 'Bug', 'u', 0, 0)",
        p.projectId
      );
      expect(() =>
        sql.exec(
          "INSERT INTO work_item_templates (id, project_id, name, priority, created_by, created_at, updated_at) VALUES ('t2', ?, 'X', 'asap', 'u', 0, 0)",
          p.projectId
        )
      ).toThrow();
      sql.exec("DELETE FROM work_item_templates WHERE id = 't1'");
    });
  });

  it("adds initiative updates and milestones that go with their initiative (workspace v46)", async () => {
    const p = await setupProject();
    await runInDurableObject(workspaceStub(env, p.workspace.id), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec("INSERT INTO initiatives (id, name, created_by, created_at, updated_at) VALUES ('i9', 'G', 'u', 0, 0)");
      sql.exec(
        "INSERT INTO initiative_updates (id, initiative_id, health, created_by, created_at) VALUES ('u1', 'i9', 'on_track', 'u', 0)"
      );
      expect(() =>
        sql.exec(
          "INSERT INTO initiative_updates (id, initiative_id, health, created_by, created_at) VALUES ('u2', 'i9', 'fine', 'u', 0)"
        )
      ).toThrow();
      sql.exec(
        "INSERT INTO initiative_milestones (id, initiative_id, name, created_at) VALUES ('m1', 'i9', 'Beta', 0)"
      );
      sql.exec("DELETE FROM initiatives WHERE id = 'i9'");
      expect(sql.exec("SELECT count(*) AS n FROM initiative_updates").one().n).toBe(0);
      expect(sql.exec("SELECT count(*) AS n FROM initiative_milestones").one().n).toBe(0);
    });
  });

  it("adds initiatives whose module links go with the module or the initiative (workspace v45)", async () => {
    const p = await setupProject();
    const moduleId = uuid();
    expectCommitted(await p.run(p.member, op("module", "create", moduleId, { project_id: p.projectId, name: "M" })));
    await runInDurableObject(workspaceStub(env, p.workspace.id), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec(
        "INSERT INTO initiatives (id, name, created_by, created_at, updated_at) VALUES ('i1', 'Goal', 'u', 0, 0)"
      );
      sql.exec("INSERT INTO initiative_modules (initiative_id, module_id) VALUES ('i1', ?)", moduleId);
      expect(() =>
        sql.exec(
          "INSERT INTO initiatives (id, name, status, created_by, created_at, updated_at) VALUES ('i2', 'X', 'someday', 'u', 0, 0)"
        )
      ).toThrow();
      sql.exec("DELETE FROM modules WHERE id = ?", moduleId);
      expect(sql.exec("SELECT count(*) AS n FROM initiative_modules").one().n).toBe(0);
      sql.exec("DELETE FROM initiatives WHERE id = 'i1'");
    });
  });

  it("adds cycle rollover, leaving cycles that already ended alone (workspace v44)", async () => {
    const rollover = WORKSPACE_MIGRATIONS.find((m) => m.version === 44)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE cycles_v44 (id TEXT PRIMARY KEY, end_date TEXT) STRICT");
      sql.exec("ALTER TABLE cycles RENAME TO cycles_real");
      sql.exec("ALTER TABLE cycles_v44 RENAME TO cycles");
      sql.exec(
        "INSERT INTO cycles (id, end_date) VALUES ('old', '2000-01-01'), ('later', '2999-01-01'), ('open', NULL)"
      );
      state.storage.transactionSync(() => rollover.up(sql));
      const rolled = sql
        .exec<{ id: string; rolled_over_at: number | null }>("SELECT id, rolled_over_at FROM cycles ORDER BY id")
        .toArray();
      expect(rolled).toEqual([
        { id: "later", rolled_over_at: null },
        { id: "old", rolled_over_at: 0 },
        { id: "open", rolled_over_at: null },
      ]);
      sql.exec("DROP TABLE cycles");
      sql.exec("ALTER TABLE cycles_real RENAME TO cycles");
    });
  });

  it("turns every project feature on (workspace v43)", async () => {
    const features = WORKSPACE_MIGRATIONS.find((m) => m.version === 43)!;
    // A real project, switched off the way projects made before v43 were.
    const p = await setupProject();
    await runInDurableObject(workspaceStub(env, p.workspace.id), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec(
        "UPDATE projects SET agile_view = 0, planning_view = 0, boards_view = 0, costs_view = 0, inbox_view = 0"
      );
      state.storage.transactionSync(() => features.up(sql));
      expect(
        sql.exec("SELECT agile_view + planning_view + boards_view + costs_view + inbox_view AS n FROM projects").one().n
      ).toBe(5);
    });
  });

  it("puts every existing workspace in Combined mode and accepts only the three modes (auth v16)", async () => {
    const mode = AUTH_MIGRATIONS.find((m) => m.version === 16)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE workspaces (id TEXT PRIMARY KEY) STRICT");
      sql.exec("INSERT INTO workspaces (id) VALUES ('w1')");
      state.storage.transactionSync(() => mode.up(sql));
      expect(sql.exec("SELECT mode FROM workspaces").one().mode).toBe("combined");
      sql.exec("UPDATE workspaces SET mode = 'startup'");
      expect(() => sql.exec("UPDATE workspaces SET mode = 'huge'")).toThrow();
    });
  });

  it("trusts existing accounts without a password only (auth v20)", async () => {
    const verified = AUTH_MIGRATIONS.find((m) => m.version === 20)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE users (id TEXT PRIMARY KEY, password_hash TEXT) STRICT");
      sql.exec("INSERT INTO users (id, password_hash) VALUES ('link', NULL), ('password', 'hash')");
      state.storage.transactionSync(() => verified.up(sql));
      expect(sql.exec("SELECT id, born_verified FROM users ORDER BY id").toArray()).toEqual([
        { id: "link", born_verified: 1 },
        { id: "password", born_verified: 0 },
      ]);
    });
  });

  it("adds single sign-on and SCIM settings that go with their workspace (auth v15)", async () => {
    const sso = AUTH_MIGRATIONS.find((m) => m.version === 15)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE workspaces (id TEXT PRIMARY KEY) STRICT");
      sql.exec("INSERT INTO workspaces (id) VALUES ('w1')");
      state.storage.transactionSync(() => sso.up(sql));
      sql.exec(
        "INSERT INTO sso_connections (workspace_id, issuer, client_id, client_secret, updated_by, updated_at) VALUES ('w1', 'https://idp.test', 'c', 'sealed', 'u', 0)"
      );
      sql.exec("INSERT INTO scim_tokens (workspace_id, token_hash, created_at) VALUES ('w1', 'h', 0)");
      expect(() => sql.exec("UPDATE sso_connections SET enforced = 2")).toThrow();
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec("DELETE FROM workspaces WHERE id = 'w1'");
      expect(sql.exec("SELECT count(*) AS n FROM sso_connections").one().n).toBe(0);
      expect(sql.exec("SELECT count(*) AS n FROM scim_tokens").one().n).toBe(0);
    });
  });

  it("adds approved domains that go with their workspace, and session devices (auth v14)", async () => {
    const domains = AUTH_MIGRATIONS.find((m) => m.version === 14)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE workspaces (id TEXT PRIMARY KEY) STRICT");
      sql.exec("CREATE TABLE sessions (id TEXT PRIMARY KEY) STRICT");
      sql.exec("INSERT INTO workspaces (id) VALUES ('w1')");
      sql.exec("INSERT INTO sessions (id) VALUES ('s1')");
      state.storage.transactionSync(() => domains.up(sql));
      expect(sql.exec("SELECT user_agent FROM sessions").one().user_agent).toBe("");
      sql.exec("INSERT INTO workspace_domains (workspace_id, domain, created_at) VALUES ('w1', 'acme.test', 0)");
      expect(() =>
        sql.exec("INSERT INTO workspace_domains (workspace_id, domain, created_at) VALUES ('w1', 'acme.test', 1)")
      ).toThrow();
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec("DELETE FROM workspaces WHERE id = 'w1'");
      expect(sql.exec("SELECT count(*) AS n FROM workspace_domains").one().n).toBe(0);
    });
  });

  it("adds Discover entries and likes that go when the page is unpublished (auth v13)", async () => {
    const discover = AUTH_MIGRATIONS.find((m) => m.version === 13)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE users (id TEXT PRIMARY KEY) STRICT");
      sql.exec("CREATE TABLE public_anchors (anchor TEXT PRIMARY KEY) STRICT");
      sql.exec("INSERT INTO users (id) VALUES ('u1')");
      sql.exec("INSERT INTO public_anchors (anchor) VALUES ('a1')");
      state.storage.transactionSync(() => discover.up(sql));
      sql.exec("INSERT INTO public_directory (anchor, workspace_id, name, updated_at) VALUES ('a1', 'w1', 'Alpha', 0)");
      sql.exec("INSERT INTO project_likes (anchor, user_id, created_at) VALUES ('a1', 'u1', 0)");
      // One like per person per project.
      expect(() =>
        sql.exec("INSERT INTO project_likes (anchor, user_id, created_at) VALUES ('a1', 'u1', 1)")
      ).toThrow();
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec("DELETE FROM public_anchors WHERE anchor = 'a1'");
      expect(sql.exec("SELECT count(*) AS n FROM public_directory").one().n).toBe(0);
      expect(sql.exec("SELECT count(*) AS n FROM project_likes").one().n).toBe(0);
    });
  });

  it("adds feedback that goes with the account that sent it (auth v11)", async () => {
    const feedback = AUTH_MIGRATIONS.find((m) => m.version === 11)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL) STRICT");
      sql.exec("INSERT INTO users (id, email) VALUES ('u1', 'a@example.com')");
      state.storage.transactionSync(() => feedback.up(sql));
      sql.exec(
        "INSERT INTO feedback (id, user_id, email, kind, message, created_at) VALUES ('f1', 'u1', 'a@example.com', 'bug', 'Broken', 0)"
      );
      expect(() =>
        sql.exec(
          "INSERT INTO feedback (id, user_id, email, kind, message, created_at) VALUES ('f2', 'u1', 'a@example.com', 'rant', 'x', 0)"
        )
      ).toThrow();
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec("DELETE FROM users WHERE id = 'u1'");
      expect(sql.exec("SELECT count(*) AS n FROM feedback").one().n).toBe(0);
    });
  });

  it("gives existing accounts an empty picture and cover (auth v8)", async () => {
    const images = AUTH_MIGRATIONS.find((m) => m.version === 8)!;
    // Any spare database will do: the migration only needs a users table with people in it.
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL) STRICT");
      sql.exec("INSERT INTO users (id, email) VALUES ('u1', 'a@example.com')");
      state.storage.transactionSync(() => images.up(sql));
      expect(sql.exec("SELECT avatar_url, cover_url FROM users").toArray()).toEqual([
        { avatar_url: "", cover_url: "" },
      ]);
    });
  });

  it("gives existing workspaces an empty logo, and adds public page addresses (auth v9, v10)", async () => {
    const logos = AUTH_MIGRATIONS.find((m) => m.version === 9)!;
    const anchors = AUTH_MIGRATIONS.find((m) => m.version === 10)!;
    await runInDurableObject(workspaceStub(env, crypto.randomUUID()), (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE workspaces (id TEXT PRIMARY KEY, slug TEXT NOT NULL) STRICT");
      sql.exec("INSERT INTO workspaces (id, slug) VALUES ('w1', 'acme')");
      state.storage.transactionSync(() => {
        logos.up(sql);
        anchors.up(sql);
      });
      expect(sql.exec("SELECT logo_url FROM workspaces").one().logo_url).toBe("");
      sql.exec("INSERT INTO public_anchors (anchor, workspace_id, project_id) VALUES ('a1', 'w1', 'p1')");
      // An address goes with its workspace.
      sql.exec("PRAGMA foreign_keys = ON");
      sql.exec("DELETE FROM workspaces WHERE id = 'w1'");
      expect(sql.exec("SELECT count(*) AS n FROM public_anchors").one().n).toBe(0);
    });
  });

  it("gives existing modules no links, and adds publishing that goes with its project (workspace v32, v33)", async () => {
    const p = await setupProject();
    const links = WORKSPACE_MIGRATIONS.find((m) => m.version === 32)!;
    const publishing = WORKSPACE_MIGRATIONS.find((m) => m.version === 33)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec(
        "INSERT INTO modules (id, project_id, name, sort_order, created_by, created_at, updated_at) VALUES ('m1', ?, 'M', 1, 'u1', 0, 0)",
        p.projectId
      );
      sql.exec("ALTER TABLE modules DROP COLUMN links");
      sql.exec("DROP TABLE published_projects");
      state.storage.transactionSync(() => {
        links.up(sql);
        publishing.up(sql);
      });
      expect(sql.exec("SELECT links FROM modules WHERE id = 'm1'").one().links).toBe("[]");
      sql.exec(
        "INSERT INTO published_projects (project_id, id, anchor, settings, created_by, created_at, updated_at) VALUES (?, 'x', 'a', '{}', 'u1', 0, 0)",
        p.projectId
      );
      sql.exec("DELETE FROM projects WHERE id = ?", p.projectId);
      expect(sql.exec("SELECT count(*) AS n FROM published_projects").one().n).toBe(0);
    });
  });

  it("gives existing docs no sharing, keeping them (workspace v36)", async () => {
    const p = await setupProject();
    const pageId = uuid();
    expectCommitted(await p.run(p.member, op("page", "create", pageId, { project_id: p.projectId, name: "Doc" })));
    const sharing = WORKSPACE_MIGRATIONS.find((m) => m.version === 36)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("ALTER TABLE pages DROP COLUMN shared_with");
      state.storage.transactionSync(() => sharing.up(sql));
      expect(sql.exec("SELECT id, shared_with FROM pages").toArray()).toEqual([{ id: pageId, shared_with: "{}" }]);
    });
  });

  it("lets connections be Gogs, keeping existing connections, deliveries and secrets (workspace v40)", async () => {
    const p = await setupProject();
    const gogs = WORKSPACE_MIGRATIONS.find((m) => m.version === 40)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec(
        "INSERT INTO agile_integrations (id, project_id, provider, repository, created_by, created_at, updated_at) VALUES ('i1', ?, 'slack', 'chan', 'u1', 0, 0)",
        p.projectId
      );
      sql.exec(
        "INSERT INTO agile_deliveries (id, project_id, integration_id, event_key, event, result, created_by, created_at, updated_at) VALUES ('d1', ?, 'i1', 'k', 'e', 'ok', 'u1', 0, 0)",
        p.projectId
      );
      sql.exec("INSERT INTO integration_secrets (integration_id, value) VALUES ('i1', 'sealed')");
      // Back to the v29 tables (which refuse 'gogs'), then forward again.
      sql.exec("PRAGMA foreign_keys = OFF");
      sql.exec("UPDATE agile_integrations SET provider = provider");
      state.storage.transactionSync(() => gogs.up(sql));
      expect(sql.exec("SELECT count(*) AS n FROM agile_deliveries").one().n).toBe(1);
      expect(sql.exec("SELECT value FROM integration_secrets").one().value).toBe("sealed");
      sql.exec(
        "INSERT INTO agile_integrations (id, project_id, provider, repository, created_by, created_at, updated_at) VALUES ('i2', ?, 'gogs', 'acme/shop', 'u1', 0, 0)",
        p.projectId
      );
      expect(sql.exec("SELECT provider FROM agile_integrations ORDER BY id").toArray()).toEqual([
        { provider: "slack" },
        { provider: "gogs" },
      ]);
    });
  });

  it("keeps history through moves, leaving the clean-up to remove orphans (workspace v35)", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const pageId = uuid();
    expectCommitted(await p.run(p.member, op("page", "create", pageId, { project_id: p.projectId, name: "Doc" })));
    const [pageVersions, descriptionHistory, survives] = [26, 34, 35].map((version) =>
      WORKSPACE_MIGRATIONS.find((m) => m.version === version)!
    );
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      // The tables as v26 and v34 made them, with a row each.
      sql.exec("DROP TABLE page_versions");
      sql.exec("DROP TABLE description_versions");
      state.storage.transactionSync(() => {
        pageVersions!.up(sql);
        descriptionHistory!.up(sql);
      });
      sql.exec(
        "INSERT INTO page_versions (id, page_id, project_id, state, owned_by, created_at) VALUES ('pv', ?, ?, x'00', 'u1', 0)",
        pageId,
        p.projectId
      );
      sql.exec(
        "INSERT INTO description_versions (id, work_item_id, project_id, description_html, owned_by, created_at, last_saved_at) VALUES ('dv', ?, ?, '<p>x</p>', 'u1', 0, 0)",
        itemId,
        p.projectId
      );
      state.storage.transactionSync(() => survives!.up(sql));
      // Deleting the rows (as a move does, before creating them again) keeps their history.
      sql.exec("DELETE FROM pages WHERE id = ?", pageId);
      sql.exec("DELETE FROM work_items WHERE id = ?", itemId);
      expect(sql.exec("SELECT id FROM page_versions").toArray()).toEqual([{ id: "pv" }]);
      expect(sql.exec("SELECT id FROM description_versions").toArray()).toEqual([{ id: "dv" }]);
      dropOrphanContents(sql);
      expect(sql.exec("SELECT count(*) AS n FROM page_versions").one().n).toBe(0);
      expect(sql.exec("SELECT count(*) AS n FROM description_versions").one().n).toBe(0);
    });
  });

  it("adds description history that goes with its work item (workspace v34)", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const history = WORKSPACE_MIGRATIONS.find((m) => m.version === 34)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE description_versions");
      state.storage.transactionSync(() => history.up(sql));
      expect(sql.exec("SELECT count(*) AS n FROM work_items").one().n).toBe(1);
      sql.exec(
        "INSERT INTO description_versions (id, work_item_id, project_id, description_html, owned_by, created_at, last_saved_at) VALUES ('v1', ?, ?, '<p>x</p>', 'u1', 0, 0)",
        itemId,
        p.projectId
      );
      sql.exec("DELETE FROM work_items WHERE id = ?", itemId);
      expect(sql.exec("SELECT count(*) AS n FROM description_versions").one().n).toBe(0);
    });
  });

  it("gives existing members an empty picture, keeping them (workspace v31)", async () => {
    const p = await setupProject();
    const pictures = WORKSPACE_MIGRATIONS.find((m) => m.version === 31)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      const before = sql.exec("SELECT count(*) AS n FROM members").one().n;
      sql.exec("ALTER TABLE members DROP COLUMN avatar_url");
      state.storage.transactionSync(() => pictures.up(sql));
      expect(sql.exec("SELECT count(*) AS n FROM members").one().n).toBe(before);
      expect(sql.exec("SELECT DISTINCT avatar_url FROM members").toArray()).toEqual([{ avatar_url: "" }]);
    });
  });

  it("adds the webhooks table to a database that already has work, keeping that work", async () => {
    const p = await setupProject();
    await p.createItem(p.member);
    const webhooks = WORKSPACE_MIGRATIONS.find((m) => m.version === 30)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE webhooks");
      state.storage.transactionSync(() => webhooks.up(sql));
      expect(sql.exec("SELECT count(*) AS n FROM work_items").one().n).toBe(1);
      sql.exec(
        "INSERT INTO webhooks (id, config, events, created_by, created_at, updated_at) VALUES ('h1', 'sealed', '{}', 'u1', 0, 0)"
      );
      expect(sql.exec("SELECT is_active FROM webhooks").one().is_active).toBe(1);
      expect(() => sql.exec("UPDATE webhooks SET is_active = 2")).toThrow();
    });
  });

  it("adds reactions to a database that already has work items, one per person and emoji", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const reactions = WORKSPACE_MIGRATIONS.find((m) => m.version === 27)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE reactions");
      state.storage.transactionSync(() => reactions.up(sql));
      expect(sql.exec("SELECT count(*) AS n FROM work_items").one().n).toBe(1);
      const add = (id: string) =>
        sql.exec(
          `INSERT INTO reactions (id, project_id, work_item_id, comment_id, user_id, reaction, created_by, created_at, updated_at)
           VALUES (?, ?, ?, NULL, 'u1', '👍', 'u1', 0, 0)`,
          id,
          p.projectId,
          itemId
        );
      add("r1");
      // A second identical reaction is refused even with no comment (NULLs would slip past UNIQUE).
      expect(() => add("r2")).toThrow(/UNIQUE/);
    });
  });

  it("adds checklist items to a database that already has work items (workspace v50)", async () => {
    const p = await setupProject();
    const { itemId } = await p.createItem(p.member);
    const checklists = WORKSPACE_MIGRATIONS.find((m) => m.version === 50)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE checklist_items");
      state.storage.transactionSync(() => checklists.up(sql));
      expect(sql.exec("SELECT count(*) AS n FROM work_items").one().n).toBe(1);
      const add = (id: string, done: number) =>
        sql.exec(
          `INSERT INTO checklist_items (id, project_id, work_item_id, text, done, sort_order, created_by, created_at, updated_at)
           VALUES (?, ?, ?, 'Step', ?, 65535, 'u1', 0, 0)`,
          id,
          p.projectId,
          itemId,
          done
        );
      add("c1", 1);
      // done is a flag.
      expect(() => add("c2", 2)).toThrow();
      expect(sql.exec("SELECT done FROM checklist_items").toArray()).toEqual([{ done: 1 }]);
    });
  });

  it("starts each project's numbers from its highest one (workspace v62)", async () => {
    const p = await setupProject();
    await p.createItem(p.member);
    const { itemId } = await p.createItem(p.member);
    const numbers = WORKSPACE_MIGRATIONS.find((m) => m.version === 62)!;
    await runInDurableObject(p.stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TRIGGER work_items_number; DROP TABLE item_numbers");
      state.storage.transactionSync(() => numbers.up(sql));
      expect(sql.exec("SELECT * FROM item_numbers").toArray()).toEqual([{ project_id: p.projectId, last: 2 }]);
    });
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId)));
    const { itemId: next } = await p.createItem(p.member);
    expect(await p.sql("SELECT sequence_id FROM work_items WHERE id = ?", next)).toEqual([{ sequence_id: 3 }]);
    // The project takes its row with it.
    expectCommitted(await p.run(p.member, op("project", "delete", p.projectId)));
    expect(await p.sql("SELECT * FROM item_numbers")).toEqual([]);
  });
});
