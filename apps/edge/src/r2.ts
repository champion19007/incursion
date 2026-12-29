// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Presigned R2 URLs (S3 API, SigV4 query signing). Browsers upload and download directly;
// file bytes never pass through a Worker or Durable Object.

import { AwsClient } from "aws4fetch";
import type { Env } from "./env";
import { HttpError } from "./http";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Images can't be work item attachments: by declared type or by file name, since the type is the client's word. */
export const isImageFile = (contentType: string, name: string) =>
  /^image\//i.test(contentType) || /\.(png|jpe?g|gif|webp|bmp|svg|ico|heic|heif|avif|tiff?)$/i.test(name);

/**
 * Ceilings under R2's free amounts (10 GB stored, 1 million class A writes a month), so the
 * bucket never bills. Uploads stop first; backups keep running a little longer. Writes that are
 * not counted here (lists, alert markers) are few and fit in the gap below 1 million.
 */
export const R2_CEILINGS = {
  upload: { bytes: 8_000_000_000, writesPerMonth: 500_000 },
  backup: { bytes: 9_500_000_000, writesPerMonth: 900_000 },
} as const;
export type TR2WriteKind = keyof typeof R2_CEILINGS;
export const UPLOAD_URL_TTL_SECONDS = 10 * 60;
export const DOWNLOAD_URL_TTL_SECONDS = 60 * 60;

const r2Config = (env: Env) => {
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET_NAME) {
    throw new HttpError(503, "storage_not_configured");
  }
  return {
    client: new AwsClient({
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      service: "s3",
      region: "auto",
    }),
    base: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET_NAME}`,
  };
};

const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

/** Keeps a readable, safe file name: letters, digits, dot, dash, underscore. */
export const safeFileName = (name: unknown) => {
  const cleaned = (typeof name === "string" ? name : "")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[.-]+/, "")
    .slice(-120);
  return cleaned || "file";
};

/** Every object of a workspace lives under this prefix; download checks rely on it. */
export const workspacePrefix = (workspaceId: string) => `ws/${workspaceId}/`;

/** Folder (under the workspace prefix) for images inside documents; never cleaned as orphans. */
export const EDITOR_FOLDER = "editor/";

/** The file key an editor asset id stands for (base64url of the key), or null if it is not one. */
export const editorAssetKey = (assetId: string): string | null => {
  try {
    const bytes = Uint8Array.from(atob(assetId.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    const key = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    return key.includes("..") ? null : key;
  } catch {
    return null;
  }
};

export const presignUpload = async (
  env: Env,
  input: { workspaceId: string; fileName: unknown; contentType: unknown; size: unknown }
) => {
  const size = Number(input.size);
  if (!Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_BYTES) throw new HttpError(400, "invalid_size");
  const contentType =
    typeof input.contentType === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(input.contentType)
      ? input.contentType
      : "application/octet-stream";
  const key = `${workspacePrefix(input.workspaceId)}${crypto.randomUUID()}/${safeFileName(input.fileName)}`;
  const { client, base } = r2Config(env);
  const url = new URL(`${base}/${encodeKey(key)}`);
  url.searchParams.set("X-Amz-Expires", String(UPLOAD_URL_TTL_SECONDS));
  // Content-Type and Content-Length are signed: the browser must upload exactly what was approved.
  const signed = await client.sign(url.toString(), {
    method: "PUT",
    headers: { "content-type": contentType, "content-length": String(size) },
    aws: { signQuery: true, allHeaders: true },
  });
  return {
    key,
    url: signed.url,
    method: "PUT" as const,
    headers: { "content-type": contentType },
    expiresIn: UPLOAD_URL_TTL_SECONDS,
  };
};

/** A short-lived link that downloads one of this workspace's files. */
export const presignDownload = async (env: Env, input: { workspaceId: string; key: unknown }) => {
  const key = typeof input.key === "string" ? input.key : "";
  if (!key.startsWith(workspacePrefix(input.workspaceId)) || key.includes("..")) {
    throw new HttpError(404, "file_not_found");
  }
  const { client, base } = r2Config(env);
  const url = new URL(`${base}/${encodeKey(key)}`);
  url.searchParams.set("X-Amz-Expires", String(DOWNLOAD_URL_TTL_SECONDS));
  const signed = await client.sign(url.toString(), { method: "GET", aws: { signQuery: true } });
  return { url: signed.url, expiresIn: DOWNLOAD_URL_TTL_SECONDS };
};
