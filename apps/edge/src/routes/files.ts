// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub } from "../auth/stub";
import type { Env } from "../env";
import { HttpError, json, readJson } from "../http";
import {
  EDITOR_FOLDER,
  editorAssetKey,
  MAX_UPLOAD_BYTES,
  presignDownload,
  presignUpload,
  safeFileName,
  workspacePrefix,
} from "../r2";
import { authenticate, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

/**
 * Counts a workspace upload, or refuses it: past the workspace's cap (instance settings), or
 * near R2's free amounts so storage never bills.
 */
const reserveUpload = async (env: Env, workspaceId: string, size: number) => {
  const refused = await authStub(env).reserveUpload(workspaceId, size);
  if (refused) throw new HttpError(507, refused);
};

route("POST", "/api/workspaces/:slug/files/upload-url", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const workspace = unwrap(await stub.checkUpload(user.id));
  const body = await readJson<{ fileName?: unknown; contentType?: unknown; size?: unknown }>(request);
  // An invalid size is refused by presignUpload; a valid one counts once the link is handed out.
  const size = Number(body.size);
  if (Number.isInteger(size) && size > 0 && size <= MAX_UPLOAD_BYTES) await reserveUpload(env, workspace.id, size);
  return json(
    await presignUpload(env, {
      workspaceId: workspace.id,
      fileName: body.fileName,
      contentType: body.contentType,
      size: body.size,
    })
  );
});

route("GET", "/api/workspaces/:slug/files/download-url", async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const key = url.searchParams.get("key") ?? "";
  unwrap(await stub.canOpenFile(user.id, key));
  return json(await presignDownload(env, { workspaceId: workspace.id, key }));
});

// Uploads a file through the app's own origin, so the storage bucket needs no CORS rule. The
// server chooses the key, under this workspace's prefix; the client keeps it on the record.
route("PUT", "/api/workspaces/:slug/files/upload", async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const workspace = unwrap(await stub.checkUpload(user.id));
  const size = Number(request.headers.get("content-length"));
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(411, "length_required");
  if (size > MAX_UPLOAD_BYTES) throw new HttpError(413, "file_too_large");
  await reserveUpload(env, workspace.id, size);
  const contentType = request.headers.get("content-type") ?? "";
  // Images inside documents (kind=editor) live in their own folder, which the daily orphan
  // clean-up leaves alone: unlike attachments, nothing records them as rows.
  const folder = url.searchParams.get("kind") === "editor" ? EDITOR_FOLDER : "";
  const key = `${workspacePrefix(workspace.id)}${folder}${crypto.randomUUID()}/${safeFileName(url.searchParams.get("name"))}`;
  await env.FILES.put(key, request.body, {
    httpMetadata: { contentType: /^[\w.+-]+\/[\w.+-]+$/.test(contentType) ? contentType : "application/octet-stream" },
  });
  return json({ key, size }, { status: 201 });
});

// Opens a workspace file (an attachment link): checks membership, then streams it. The address
// stays the same, so it can be stored on the record.
route("GET", "/api/workspaces/:slug/files/open", async (request, env, params, url) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const key = url.searchParams.get("key") ?? "";
  if (!key.startsWith(workspacePrefix(workspace.id)) || key.includes("..")) throw new HttpError(404, "not_found");
  unwrap(await stub.canOpenFile(user.id, key));
  const file = await env.FILES.get(key);
  if (!file) throw new HttpError(404, "not_found");
  const name = key.split("/").at(-1) ?? "file";
  return new Response(file.body, {
    headers: {
      "content-type": file.httpMetadata?.contentType ?? "application/octet-stream",
      // Shown in the browser only for types that cannot run script; everything else downloads.
      "content-disposition": `${/^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain)$/.test(file.httpMetadata?.contentType ?? "") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
});

// Images inside documents, at the addresses the editor uses. The asset id is the file's key
// (base64url); after the usual checks this redirects to the file route above.
for (const path of [
  "/api/assets/v2/workspaces/:slug/:assetId{/}?",
  "/api/assets/v2/workspaces/:slug/download/:assetId{/}?",
  "/api/assets/v2/workspaces/:slug/projects/:projectId/:assetId{/}?",
  "/api/assets/v2/workspaces/:slug/projects/:projectId/download/:assetId{/}?",
]) {
  route("GET", path, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { workspace, stub } = await resolveWorkspace(env, params.slug!);
    unwrap(await stub.info(user.id));
    const key = editorAssetKey(params.assetId!);
    if (!key?.startsWith(`${workspacePrefix(workspace.id)}${EDITOR_FOLDER}`)) throw new HttpError(404, "not_found");
    const target = `/api/workspaces/${encodeURIComponent(params.slug!)}/files/open?key=${encodeURIComponent(key)}`;
    return new Response(null, { status: 302, headers: { location: target } });
  });
}
