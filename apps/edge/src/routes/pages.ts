// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub, workspaceStub } from "../auth/stub";
import { HttpError, json, normaliseSlug, readJson } from "../http";
import { PUBLIC_PAGE_HEADERS, renderDoc } from "../public-board";
import { PAGE_ANCHOR } from "../workspace/page-extras";
import { authenticate, resolveWorkspace, unwrap } from "./caller";
import { notFoundPage } from "./publish";
import { route } from "./router";

/** A whole doc in base64 plus its html preview. */
const MAX_PAGE_SAVE_BYTES = 4 * 1024 * 1024;

// A doc's document: the Yjs state as raw bytes (empty when never saved). Read access follows the
// doc's visibility; x-can-edit says whether a save would be accepted.
route("GET", "/api/workspaces/:slug/pages/:pageId/content", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const { state, canEdit } = unwrap(await stub.pageContent(user.id, params.pageId!));
  return new Response(state ?? new Uint8Array(), {
    headers: { "content-type": "application/octet-stream", "x-can-edit": canEdit ? "1" : "0" },
  });
});

// Saves a doc when the live socket is not connected: a Yjs update (base64) merged into the stored
// document, and the editor's html as the synced preview. The editor sends exactly this shape.
route("PUT", "/api/workspaces/:slug/pages/:pageId/content", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (Number(request.headers.get("content-length")) > MAX_PAGE_SAVE_BYTES) throw new HttpError(413, "page_too_large");
  const body = await readJson<{ description_binary?: unknown; description_html?: unknown }>(request);
  if (typeof body.description_binary !== "string" || typeof body.description_html !== "string") {
    throw new HttpError(400, "invalid_document");
  }
  let update: Uint8Array;
  try {
    update = Uint8Array.from(atob(body.description_binary), (c) => c.charCodeAt(0));
  } catch {
    throw new HttpError(400, "invalid_document");
  }
  unwrap(await stub.savePageContent(user.id, params.pageId!, update, body.description_html));
  return json({ ok: true });
});

route("GET", "/api/workspaces/:slug/projects/:projectId/automation-runs", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const runs = unwrap(await stub.automationRuns(user.id, params.projectId!));
  return json(runs);
});

const PAGE = "/api/workspaces/:slug/pages/:pageId";

for (const prefix of ["/api/workspaces/:slug/projects/:projectId/pages/:pageId", PAGE]) {
  route("GET", `${prefix}/versions`, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    const versions = unwrap(await stub.pageVersions(user.id, params.pageId!));
    return json(versions);
  });

  route("GET", `${prefix}/versions/:versionId`, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    const version = unwrap(await stub.pageVersion(user.id, params.pageId!, params.versionId!));
    return json(version);
  });

  route("POST", `${prefix}/versions/:versionId/restore`, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    unwrap(await stub.restorePageVersion(user.id, params.pageId!, params.versionId!));
    return json({ ok: true });
  });
}

route("GET", `${PAGE}/extras`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.pageExtras(user.id, params.pageId!)));
});

route("POST", `${PAGE}/views`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.recordPageView(user.id, params.pageId!));
  return json({ ok: true });
});

route("PUT", `${PAGE}/follow`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ following?: unknown }>(request);
  unwrap(await stub.setPageFollow(user.id, params.pageId!, body.following === true));
  return json({ ok: true });
});

route("GET", "/api/workspaces/:slug/followed-pages", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ page_ids: unwrap(await stub.followedPages(user.id)) });
});

route("GET", "/api/workspaces/:slug/viewed-pages", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ views: unwrap(await stub.viewedPages(user.id)) });
});

route("POST", `${PAGE}/comments`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const input = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.addPageComment(user.id, params.pageId!, input)), { status: 201 });
});

route("DELETE", `${PAGE}/comments/:commentId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deletePageComment(user.id, params.pageId!, params.commentId ?? ""));
  return new Response(null, { status: 204 });
});

route("PUT", `${PAGE}/publish`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ published?: unknown }>(request);
  return json(unwrap(await stub.setPagePublished(user.id, params.pageId!, body.published === true)));
});

/**
 * A published doc, readable without signing in. Not cached: taking a doc down, or making it
 * private, must hide it at once. ponytail: a DO call per view; cache with a purge if traffic grows.
 */
route("GET", "/spaces/pages/:slug/:anchor", async (_request, env, params) => {
  if (!PAGE_ANCHOR.test(params.anchor ?? "")) return notFoundPage();
  const workspace = await authStub(env).resolveWorkspace(normaliseSlug(params.slug ?? ""));
  if (!workspace) return notFoundPage();
  const doc = await workspaceStub(env, workspace.id).publishedPage(params.anchor!);
  return doc ? new Response(renderDoc(doc.name, doc.html), { headers: PUBLIC_PAGE_HEADERS }) : notFoundPage();
});
