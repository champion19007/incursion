// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { mcpChallenge } from "../auth/oauth";
import { errorResponse, HttpError, normaliseSlug } from "../http";
import { handleMcp } from "../mcp/handler";
import { checkAccess } from "../pro";
import { authenticate, resolveWorkspace, socketRequest } from "./caller";
import { route } from "./router";

// MCP (Model Context Protocol)

// Streamable HTTP transport: everything goes over POST. We send no server-initiated messages and
// keep no sessions, so GET and DELETE are refused as the specification asks.
// /readonly offers only the tools that change nothing.
for (const [path, readOnly] of [
  ["/api/v1/mcp{/}?", false],
  ["/api/v1/mcp/readonly{/}?", true],
] as const) {
  for (const method of ["GET", "DELETE"])
    route(method, path, () => new Response(null, { status: 405, headers: { allow: "POST" } }));
  route("POST", path, async (request, env) => {
    try {
      const caller = await authenticate(request, env);
      const reads = readOnly || (!caller.session && caller.scope === "mcp:read");
      return await handleMcp(request, env, caller.user, reads, (slug) =>
        checkAccess(env, request, caller, normaliseSlug(slug))
      );
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 401)) throw error;
      const refused = errorResponse(error);
      refused.headers.set("www-authenticate", mcpChallenge(env, readOnly, request.headers.has("authorization")));
      return refused;
    }
  });
}

// Live doc editing. The editor opens <origin>/collaboration?workspaceSlug=... and names the doc
// inside each message; the workspace object checks access per doc (see workspace/collab.ts).
route("GET", "/collaboration", async (request, env, _params, url) => {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "websocket_required");
  const upgrade = await socketRequest(request, env, "/collab");
  const { stub } = await resolveWorkspace(env, url.searchParams.get("workspaceSlug") ?? "");
  return stub.fetch(upgrade);
});
