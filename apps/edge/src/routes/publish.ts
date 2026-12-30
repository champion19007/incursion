// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub, workspaceStub } from "../auth/stub";
import type { Env } from "../env";
import { HttpError, json, readBody, readJson } from "../http";
import { EXPORT_DAYS, exportKey } from "../ops/backup";
import { PUBLIC_PAGE_HEADERS, renderBoard, renderDiscover, renderItem } from "../public-board";
import { isId } from "../workspace/sync/validate";
import { authenticate, clientIp, requireInstanceAdmin, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

/** The public contact form: a name, an address and a short message. */
const MAX_CONTACT_BYTES = 64 * 1024;

// Description history

// A work item's earlier descriptions (workspace-do.ts descriptionVersions), for anyone who may see it.
route("GET", "/api/workspaces/:slug/work-items/:itemId/description-versions", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.itemId)) throw new HttpError(404, "not_found");
  return json({ versions: unwrap(await stub.descriptionVersions(user.id, params.itemId)) });
});

route(
  "GET",
  "/api/workspaces/:slug/work-items/:itemId/description-versions/:versionId",
  async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    if (!isId(params.itemId) || !isId(params.versionId)) throw new HttpError(404, "not_found");
    return json({ version: unwrap(await stub.descriptionVersion(user.id, params.itemId, params.versionId)) });
  }
);

// Publishing

// Project > Publish (project or workspace admins): settings in the shape the screens read, and the public,
// read-only page at /spaces/issues/<anchor> (public-board.ts).
const PUBLISH = "/api/workspaces/:slug/projects/:projectId/publish";

route("GET", PUBLISH, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  return json({ publish: unwrap(await stub.publishSettings(user.id, params.projectId)) });
});

route("POST", PUBLISH, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const input = await readJson<Record<string, unknown>>(request);
  return json({ publish: unwrap(await stub.publishProject(user.id, params.projectId, input)) }, { status: 201 });
});

/** Project settings > Email me a full export: built now, emailed as a link that works 7 days. */
route("POST", "/api/workspaces/:slug/projects/:projectId/export", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  return json(unwrap(await stub.exportProject(user.id, params.projectId)), { status: 202 });
});

/** The emailed link: the export as a .json download, for EXPORT_DAYS after it was made. */
route("GET", "/api/exports/:workspaceId/:token", async (_request, env, params) => {
  if (!isId(params.workspaceId) || !ANCHOR.test(params.token ?? "")) return notFoundPage();
  const object = await env.FILES.get(exportKey(params.workspaceId!, params.token!));
  if (!object || Date.now() - object.uploaded.getTime() > EXPORT_DAYS * 24 * 60 * 60 * 1000) return notFoundPage();
  return new Response(object.body, {
    encodeBody: "manual",
    headers: {
      "content-type": "application/json",
      "content-encoding": "gzip",
      "content-disposition": `attachment; filename="project-export-${object.uploaded.toISOString().slice(0, 10)}.json"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
});

route("PATCH", PUBLISH, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const input = await readJson<Record<string, unknown>>(request);
  return json({ publish: unwrap(await stub.updatePublish(user.id, params.projectId, input)) });
});

route("DELETE", PUBLISH, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  if (!isId(params.projectId)) throw new HttpError(404, "not_found");
  const { anchor } = unwrap(await stub.unpublishProject(user.id, params.projectId));
  // The page is cached for a minute; drop it now so the address stops working at once.
  await forgetPublicPages(env, anchor);
  return new Response(null, { status: 204 });
});

/** Shown for a public address that is wrong or no longer published. */
export const notFoundPage = () =>
  new Response("This page is not published.", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" },
  });

const ANCHOR = /^[0-9a-f]{32}$/;

/** A public page from the edge cache, or made and cached for a minute. */
const cachedPage = async (request: Request, make: () => Promise<string | null>, cache = true) => {
  const cached = cache ? await caches.default.match(request) : undefined;
  if (cached) return cached;
  const html = await make();
  if (html === null) return notFoundPage();
  const response = new Response(html, { headers: PUBLIC_PAGE_HEADERS });
  if (cache) await caches.default.put(request, response.clone());
  return response;
};

/**
 * Drops a project's cached public pages (after a like or an unpublish) and Discover's.
 * ponytail: searched or sorted Discover pages (?q=, ?sort=) stay up to their minute; purge by tag if that matters.
 */
const forgetPublicPages = async (env: Env, anchor: string) => {
  const origin = new URL(env.APP_ORIGIN).origin;
  const page = `${origin}/spaces/issues/${anchor}`;
  await Promise.all([page, `${page}/`, `${origin}/spaces/discover`].map((url) => caches.default.delete(url)));
};

const boardOf = async (env: Env, anchor: string) => {
  const workspaceId = await authStub(env).resolveAnchor(anchor);
  return workspaceId ? { workspaceId, board: await workspaceStub(env, workspaceId).publicBoard(anchor) } : null;
};

/** A published project's public page: no sign-in. Cached for a minute at the edge. */
route("GET", "/spaces/issues/:anchor{/}?", async (request, env, params) => {
  if (!ANCHOR.test(params.anchor ?? "")) return notFoundPage();
  // A page right after a like or a message ("?notice=") shows fresh counts, so it is not cached.
  const notice = new URL(request.url).searchParams.get("notice") ?? "";
  return cachedPage(
    request,
    async () => {
      const found = await boardOf(env, params.anchor!);
      return found?.board ? renderBoard(found.board, await authStub(env).likesOf(params.anchor!), notice) : null;
    },
    notice === ""
  );
});

/** One work item of a published project: /spaces/issues/<anchor>/LCH-12. */
route("GET", "/spaces/issues/:anchor/:key", async (request, env, params) => {
  const sequence = Number(/^[A-Za-z0-9]+-(\d+)$/.exec(params.key ?? "")?.[1]);
  if (!ANCHOR.test(params.anchor ?? "") || !Number.isInteger(sequence)) return notFoundPage();
  return cachedPage(request, async () => {
    const workspaceId = await authStub(env).resolveAnchor(params.anchor!);
    const item = workspaceId ? await workspaceStub(env, workspaceId).publicItem(params.anchor!, sequence) : null;
    return item ? renderItem(item) : null;
  });
});

/** Discover: the published projects their admins listed (?q= search, ?sort=liked|active|new). */
route("GET", "/spaces/discover{/}?", async (request, env) =>
  cachedPage(request, async () => {
    const url = new URL(request.url);
    const search = (url.searchParams.get("q") ?? "").slice(0, 100);
    const sort = url.searchParams.get("sort") ?? "";
    return renderDiscover(await authStub(env).listDirectory({ search, sort }), search, sort);
  })
);

/** A form posted from our own public page; anything else is refused. */
const fromOurPage = (request: Request, env: Env) => request.headers.get("origin") === new URL(env.APP_ORIGIN).origin;

const backTo = (env: Env, anchor: string, notice: string) =>
  Response.redirect(`${new URL(env.APP_ORIGIN).origin}/spaces/issues/${anchor}?notice=${notice}`, 303);

/** The like button: signed-in people like a public project, or take the like back. */
route("POST", "/spaces/like/:anchor", async (request, env, params) => {
  if (!ANCHOR.test(params.anchor ?? "") || !fromOurPage(request, env)) return notFoundPage();
  let userId: string;
  try {
    userId = (await authenticate(request, env)).user.id;
  } catch {
    // Not signed in: sign in, then come back to the page.
    const origin = new URL(env.APP_ORIGIN).origin;
    return Response.redirect(`${origin}/?next_path=${encodeURIComponent(`/spaces/issues/${params.anchor}`)}`, 303);
  }
  const result = unwrap(await authStub(env).toggleLike(params.anchor!, userId));
  await forgetPublicPages(env, params.anchor!);
  return backTo(env, params.anchor!, result.liked ? "liked" : "unliked");
});

/** The contact form: a visitor's message, emailed to the project's admins. */
route("POST", "/spaces/contact/:anchor", async (request, env, params) => {
  if (!ANCHOR.test(params.anchor ?? "") || !fromOurPage(request, env)) return notFoundPage();
  const form = await new Response(await readBody(request, MAX_CONTACT_BYTES), { headers: request.headers })
    .formData()
    .catch(() => new FormData());
  // The hidden field only bots fill in: pretend it worked.
  if (String(form.get("website") ?? "") !== "") return backTo(env, params.anchor!, "sent");
  const fromEmail = String(form.get("email") ?? "")
    .trim()
    .slice(0, 254);
  const message = String(form.get("message") ?? "")
    .trim()
    .slice(0, 4000);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail) || message.length === 0) {
    return backTo(env, params.anchor!, "invalid");
  }
  const workspaceId = await authStub(env).resolveAnchor(params.anchor!);
  const target = workspaceId ? await workspaceStub(env, workspaceId).contactTarget(params.anchor!) : null;
  if (!target) return notFoundPage();
  const result = await authStub(env).sendContact({
    projectName: target.projectName,
    to: target.to,
    fromName: String(form.get("name") ?? "")
      .trim()
      .slice(0, 100),
    fromEmail,
    message,
    clientIp: clientIp(request),
  });
  if (!result.ok) return backTo(env, params.anchor!, result.code === "too_many_requests" ? "limit" : "failed");
  return backTo(env, params.anchor!, "sent");
});

/** Instance admins feature a listed project at the top of Discover: { featured }. */
route("POST", "/api/admin/discover/:anchor", async (request, env, params) => {
  const user = await requireInstanceAdmin(request, env);
  const { featured } = await readJson<{ featured?: unknown }>(request);
  unwrap(await authStub(env).setFeatured(user.id, params.anchor ?? "", featured === true));
  await forgetPublicPages(env, params.anchor ?? "");
  return new Response(null, { status: 204 });
});
