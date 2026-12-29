// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/* oxlint-disable import/no-unassigned-import -- each file adds its routes when it is imported */

// Incursion is free software: you can redistribute it and/or modify it under the terms of the
// GNU Affero General Public License version 3. It is based on Plane (https://plane.so),
// Copyright (c) 2023-present Plane Software, Inc. The source is published at SOURCE_URL.
//
// The Worker's front door: finds the route for a request and adds the security headers. The routes
// themselves are in routes/, one file per area. No password hashing happens here and no state is
// kept, so it stays inside the Workers Free CPU budget.

import { oauthMetadata } from "./auth/oauth";
import { authStub } from "./auth/stub";
import type { Env } from "./env";
import { assertSameOrigin, errorResponse, HttpError } from "./http";
import { receiveEmail } from "./inbound-email";
import { jwks } from "./keys";
import { defaultDeps } from "./ops/alerts";
import { redact, redactPath } from "./ops/diagnostics";
import { runScheduled } from "./ops/scheduled";
import { routes } from "./routes/router";
// In this order: the first route that matches wins.
import "./routes/sign-in";
import "./routes/chat-connect";
import "./routes/account";
import "./routes/agent";
import "./routes/push";
import "./routes/profile";
import "./routes/planning";
import "./routes/reviews";
import "./routes/inbound";
import "./routes/templates";
import "./routes/audit";
import "./routes/initiatives";
import "./routes/customers";
import "./routes/sso";
import "./routes/scim";
import "./routes/domains";
import "./routes/access";
import "./routes/ownership";
import "./routes/publish";
import "./routes/webhooks";
import "./routes/workspaces";
import "./routes/files";
import "./routes/pages";
import "./routes/sync";
import "./routes/rest-api";
import "./routes/oauth";
import "./routes/live";
import "./routes/operations";
import "./routes/instance";

// Cloudflare finds the two stateful parts by these names (wrangler.jsonc).
export { AuthDO } from "./auth/auth-do";
export { WorkspaceDO } from "./workspace/workspace-do";

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const handleApi = async (request: Request, env: Env, url: URL): Promise<Response> => {
  const isWebSocket = request.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (STATE_CHANGING.has(request.method) || isWebSocket) assertSameOrigin(request, env.APP_ORIGIN);
  let methodMismatch = false;
  for (const [method, pattern, handler] of routes) {
    const match = pattern.exec(url);
    if (!match) continue;
    if (method !== request.method) {
      methodMismatch = true;
      continue;
    }
    return handler(request, env, match.pathname.groups as Record<string, string>, url);
  }
  throw new HttpError(methodMismatch ? 405 : 404, methodMismatch ? "method_not_allowed" : "not_found");
};

const withSecurityHeaders = (response: Response) => {
  if (response.status === 101) return response;
  const secured = new Response(response.body, response);
  // A route that chose for itself (profile images, the chat stream) keeps its choice.
  if (!secured.headers.has("cache-control")) secured.headers.set("cache-control", "no-store");
  secured.headers.set("x-content-type-options", "nosniff");
  secured.headers.set("referrer-policy", "same-origin");
  return secured;
};

/** The error response; unexpected errors are also kept, redacted, for the admin diagnostics. */
const failed = (thrown: unknown, env: Env, url: URL, ctx: ExecutionContext) => {
  if (!(thrown instanceof HttpError)) {
    const message = redact(thrown instanceof Error ? `${thrown.name}: ${thrown.message}` : String(thrown));
    ctx.waitUntil(
      authStub(env)
        .recordError({ path: redactPath(url.pathname), message })
        .catch(() => undefined)
    );
  }
  return withSecurityHeaders(errorResponse(thrown));
};

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    // Published projects' public pages set their own headers (public-board.ts).
    if (url.pathname.startsWith("/spaces/")) {
      try {
        return await handleApi(request, env, url);
      } catch (error) {
        return failed(error, env, url, ctx);
      }
    }
    // The public half of RSA_SIGNING_KEY, for webhook receivers (src/keys.ts).
    if (url.pathname === "/.well-known/jwks.json") {
      return Response.json(await jwks(env), {
        headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" },
      });
    }
    // How apps find our sign-in (auth/oauth.ts). An app tries several names here: the ones we do not
    // have must be a plain 404, not the web app's page.
    if (/^\/\.well-known\/(oauth|openid)-/.test(url.pathname)) {
      const metadata = oauthMetadata(url.pathname, env);
      return Response.json(metadata ?? { error: "not_found" }, {
        status: metadata ? 200 : 404,
        headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" },
      });
    }
    if (!url.pathname.startsWith("/api/") && url.pathname !== "/collaboration") {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("not found", { status: 404 });
    }
    try {
      return withSecurityHeaders(await handleApi(request, env, url));
    } catch (error) {
      return failed(error, env, url, ctx);
    }
  },

  // Mail to a project's address, from Cloudflare Email Routing.
  async email(message, env) {
    await receiveEmail(message, env);
  },

  // Hourly: usage and error checks; the restore test at 03:xx UTC (see src/ops/scheduled.ts).
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduled(env, { ...defaultDeps(), now: () => new Date(controller.scheduledTime) }));
  },
} satisfies ExportedHandler<Env>;
