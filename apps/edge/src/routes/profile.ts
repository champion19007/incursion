// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub, workspaceStub } from "../auth/stub";
import { HttpError, json, readJson, sessionCookie } from "../http";
import { isId } from "../workspace/sync/validate";
import { authenticate, authenticateSession, sessionCache, unwrap } from "./caller";
import { route } from "./router";

// Personal data and name

// One person's own things (quick links, stickies, drafts, recents), stored per key as JSON text.
/** The browser encodes the key (":" arrives as %3A); the path keeps it encoded. */
const dataKey = (key: string) => {
  try {
    return decodeURIComponent(key);
  } catch {
    throw new HttpError(400, "invalid_key");
  }
};

route("GET", "/api/users/me/data/:key", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  return json({ value: await authStub(env).getUserData(user.id, dataKey(params.key!)) });
});

route("PUT", "/api/users/me/data/:key", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { value } = await readJson<{ value?: unknown }>(request);
  if (typeof value !== "string") throw new HttpError(400, "value_required");
  unwrap(await authStub(env).setUserData(user.id, dataKey(params.key!), value));
  return new Response(null, { status: 204 });
});

route("PATCH", "/api/users/me/name", async (request, env) => {
  const { user, session } = await authenticate(request, env);
  const { displayName } = await readJson<{ displayName?: unknown }>(request);
  const result = unwrap(await authStub(env).renameUser(user.id, typeof displayName === "string" ? displayName : ""));
  // The cached session holds the old name; best-effort on this isolate, others clear at the TTL.
  if (session) sessionCache.delete(session.id);
  // Every workspace shows the new name in its member list.
  await Promise.all(
    result.workspaceIds.map((id) => workspaceStub(env, id).renameMember(user.id, result.user.displayName))
  );
  return json({ user: result.user });
});

/**
 * Deletes the signed-in person's account (Settings > Account > Deactivate). Refused while they are
 * the only admin of a workspace, which is named so they can hand it over or delete it first.
 */
route("DELETE", "/api/users/me", async (request, env) => {
  const { user, session } = await authenticateSession(request, env);
  const workspaces = await authStub(env).listWorkspaces(user.id);
  const sole = await Promise.all(workspaces.map((w) => workspaceStub(env, w.id).isSoleAdmin(user.id)));
  const blocking = workspaces.filter((_w, index) => sole[index]).map((w) => w.name);
  if (blocking.length > 0) return json({ error: "sole_admin", workspaces: blocking }, { status: 409 });
  for (const workspace of workspaces)
    // oxlint-disable-next-line no-await-in-loop -- one workspace object at a time
    unwrap(await workspaceStub(env, workspace.id).leave(user.id));
  const prefix = `users/${user.id}/`;
  let cursor: string | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- pagination needs the cursor from the previous page
    const page = await env.FILES.list(cursor ? { prefix, cursor } : { prefix });
    // oxlint-disable-next-line no-await-in-loop
    if (page.objects.length > 0) await env.FILES.delete(page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  await authStub(env).deleteUser(user.id);
  sessionCache.delete(session.id);
  return new Response(null, { status: 204, headers: { "set-cookie": sessionCookie(env.APP_ORIGIN, "", 0) } });
});

// Profile pictures and covers

const IMAGE_KINDS = new Set(["avatar", "cover"]);
const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp)$/;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Stores an image for the signed-in person; it shows once the profile is saved with its address. */
route("PUT", "/api/users/me/images", async (request, env, _params, url) => {
  const { user } = await authenticate(request, env);
  const kind = url.searchParams.get("kind") ?? "";
  if (!IMAGE_KINDS.has(kind)) throw new HttpError(400, "invalid_kind");
  const contentType = request.headers.get("content-type") ?? "";
  if (!IMAGE_TYPES.test(contentType)) throw new HttpError(415, "image_required");
  const size = Number(request.headers.get("content-length"));
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(411, "length_required");
  if (size > MAX_IMAGE_BYTES) throw new HttpError(413, "file_too_large");
  // Refused near R2's free amounts, so storage never bills.
  if (!(await authStub(env).reserveR2Write(size, "upload"))) throw new HttpError(507, "storage_full");
  const path = `${user.id}/${kind}/${crypto.randomUUID()}`;
  await env.FILES.put(`users/${path}`, request.body, { httpMetadata: { contentType } });
  return json({ url: `/api/users/images/${path}` }, { status: 201 });
});

/** Profile images, for anyone signed in (teammates see each other's pictures). */
route("GET", "/api/users/images/:userId/:kind/:file", async (request, env, params) => {
  await authenticate(request, env);
  if (!isId(params.userId) || !IMAGE_KINDS.has(params.kind!) || !isId(params.file))
    throw new HttpError(404, "not_found");
  const file = await env.FILES.get(`users/${params.userId}/${params.kind}/${params.file}`);
  if (!file || !IMAGE_TYPES.test(file.httpMetadata?.contentType ?? "")) throw new HttpError(404, "not_found");
  return new Response(file.body, {
    headers: {
      "content-type": file.httpMetadata!.contentType!,
      // The address changes with every upload, so a long private cache is safe.
      "cache-control": "private, max-age=604800, immutable",
      "x-content-type-options": "nosniff",
    },
  });
});

/** Sets or clears the picture and cover ("" clears); member lists everywhere follow. */
route("PATCH", "/api/users/me/images", async (request, env) => {
  const { user, session } = await authenticate(request, env);
  const body = await readJson<{ avatarUrl?: unknown; coverUrl?: unknown }>(request);
  const images: { avatarUrl?: string; coverUrl?: string } = {};
  if (typeof body.avatarUrl === "string") images.avatarUrl = body.avatarUrl;
  if (typeof body.coverUrl === "string") images.coverUrl = body.coverUrl;
  const result = unwrap(await authStub(env).setUserImages(user.id, images));
  if (session) sessionCache.delete(session.id);
  if (images.avatarUrl !== undefined)
    await Promise.all(
      result.workspaceIds.map((id) => workspaceStub(env, id).setMemberAvatar(user.id, result.user.avatarUrl))
    );
  // Replaced images are no longer shown anywhere.
  const keys = result.replaced.map((old) => `users/${old.slice("/api/users/images/".length)}`);
  if (keys.length > 0) await env.FILES.delete(keys);
  return json({ user: result.user });
});
