// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Recent unexpected server errors for the admin diagnostics (GET /api/admin/diagnostics), with
// anything that could identify a person or open an account taken out.

/** The Workers runtime date; test/diagnostics.test.ts keeps it equal to wrangler.jsonc and workerd.capnp. */
export const COMPATIBILITY_DATE = "2026-10-15";

export const MAX_RECENT_ERRORS = 50;

/** Removes what could identify a person or open an account: emails, IDs, tokens; then shortens. */
export const redact = (text: string) =>
  text
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g, "<email>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/[A-Za-z0-9_\-.+/=]{24,}/g, "<token>")
    .slice(0, 300);

/** A request path with workspace names and IDs taken out: /api/workspaces/:slug/items/<id>. */
export const redactPath = (path: string) => redact(path.replace(/^(\/api\/workspaces\/)[^/]+/, "$1:slug"));
