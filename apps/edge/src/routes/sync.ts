// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { HttpError, json } from "../http";
import { authenticate, resolveWorkspace, socketRequest, unwrap } from "./caller";
import { route } from "./router";

// Full reload of everything the user may see, with the seq it reflects. Changes go through the
// WebSocket operation stream only; this route is read-only.
route("GET", "/api/workspaces/:slug/snapshot", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.snapshot(user.id)));
});

route("GET", "/api/workspaces/:slug/ws", async (request, env, params) => {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "websocket_required");
  const upgrade = await socketRequest(request, env, "/ws");
  const { stub } = await resolveWorkspace(env, params.slug!);
  return stub.fetch(upgrade);
});
