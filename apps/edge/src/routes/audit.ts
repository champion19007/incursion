// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { json } from "../http";
import { requireProAdmin, unwrap } from "./caller";
import { route } from "./router";

// Audit log

route("GET", "/api/workspaces/:slug/audit-log", async (request, env, params) => {
  const { user, stub } = await requireProAdmin(request, env, params.slug!, "audit_log");
  const query = new URL(request.url).searchParams;
  const before = Number(query.get("before"));
  const filter = {
    actor: query.get("actor") ?? "",
    entity: query.get("entity") ?? "",
    project: query.get("project") ?? "",
  };
  return json(unwrap(await stub.auditLog(user.id, Number.isInteger(before) && before > 0 ? before : null, filter)));
});

route("GET", "/api/workspaces/:slug/security-events", async (request, env, params) => {
  const { user, stub } = await requireProAdmin(request, env, params.slug!, "audit_log");
  return json(unwrap(await stub.securityEvents(user.id)));
});
