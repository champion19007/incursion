// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { clientEntityTables, TABLE } from "@incursion/edge-sync";
import { workspaceStub } from "../src/auth/stub";

// The browser keeps a copy of each entity table (packages/edge-sync). Ops and snapshots carry
// server rows as they are, so the client's columns must match the server's exactly.
describe("browser copy of the schema", () => {
  it("has the same columns, types, nullability and keys as the server tables", async () => {
    const stub = workspaceStub(env, crypto.randomUUID());
    await runInDurableObject(stub, (_instance, state) => {
      const sql = state.storage.sql;
      for (const statement of clientEntityTables("client_").split(";")) {
        if (statement.trim()) sql.exec(statement);
      }
      const columns = (table: string) =>
        sql
          .exec<{ name: string; type: string; notnull: number; pk: number }>(`PRAGMA table_info(${table})`)
          .toArray()
          .map(({ name, type, notnull, pk }) => ({ name, type, notnull, pk }));
      for (const table of Object.values(TABLE)) {
        expect(columns(table).length, table).toBeGreaterThan(0);
        expect(columns(`client_${table}`), table).toEqual(columns(table));
      }
    });
  });
});
