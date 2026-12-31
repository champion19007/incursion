/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TRow } from "@incursion/edge-sync";
import { iso } from "./mappers";
import { I } from "./relation-routes";
import { notFound, one, route, rows, write } from "./router";
import { bodyOf, scope, type TScope } from "./scope";
import { EdgeHttpError } from "./session";

// Links and attachments

export const toLink = (row: TRow) => ({
  id: String(row.id),
  title: String(row.title ?? ""),
  url: String(row.url),
  issue_id: String(row.work_item_id),
  created_by_id: String(row.created_by),
  created_at: iso(row.created_at),
  metadata: {},
});

const linkRow = async (s: TScope, linkId: string) => {
  const row = await one(s.copy, "SELECT * FROM work_item_links WHERE id = ?", linkId);
  return row ?? notFound("link");
};

route("GET", `${I}/issue-links`, async (_r, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  return (
    await rows(s.copy, "SELECT * FROM work_item_links WHERE work_item_id = ? ORDER BY created_at, id", issueId)
  ).map(toLink);
});

route("POST", `${I}/issue-links`, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const id = context.newId();
  await write(context, s.copy, "work_item_link", "create", id, {
    work_item_id: issueId,
    url: body.url,
    ...(typeof body.title === "string" ? { title: body.title } : {}),
  });
  return toLink(await linkRow(s, id));
});

route("PATCH", `${I}/issue-links/:linkId`, async (request, context, { slug, linkId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const fields = Object.fromEntries(Object.entries(body).filter(([key]) => key === "url" || key === "title"));
  if (Object.keys(fields).length > 0) await write(context, s.copy, "work_item_link", "update", linkId!, fields);
  return toLink(await linkRow(s, linkId!));
});

route("DELETE", `${I}/issue-links/:linkId`, async (_r, context, { slug, linkId }) => {
  const s = await scope(context, slug!);
  await linkRow(s, linkId!);
  await write(context, s.copy, "work_item_link", "delete", linkId!);
  return null;
});

const ATTACHMENTS = "/api/assets/v2/workspaces/:slug/projects/:projectId/issues/:issueId/attachments";

/** A stored attachment in the shape the screens read. */
export const toAttachment = (row: TRow, slug: string) => ({
  id: String(row.id),
  attributes: { name: String(row.name), size: Number(row.size) },
  // Served by the app's own server after a membership check (apps/edge: GET files/open).
  asset_url: `/api/workspaces/${encodeURIComponent(slug)}/files/open?key=${encodeURIComponent(String(row.file_key))}`,
  issue_id: String(row.work_item_id),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
});

route("GET", ATTACHMENTS, async (_r, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  return (
    await rows(s.copy, "SELECT * FROM work_item_attachments WHERE work_item_id = ? ORDER BY created_at, id", issueId)
  ).map((row) => toAttachment(row, slug!));
});

/** Records a file the app's server already stored (the attachment service uploads first on edge). */
route("POST", ATTACHMENTS, async (request, context, { slug, issueId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  if (typeof body.file_key !== "string") throw new EdgeHttpError(400, { error: "Upload the file first." });
  const id = context.newId();
  await write(context, s.copy, "work_item_attachment", "create", id, {
    work_item_id: issueId,
    file_key: body.file_key,
    name: body.name,
    size: body.size,
    content_type: typeof body.type === "string" && body.type ? body.type : "application/octet-stream",
  });
  const row = await one(s.copy, "SELECT * FROM work_item_attachments WHERE id = ?", id);
  return row ? toAttachment(row, slug!) : notFound("attachment");
});

route("DELETE", `${ATTACHMENTS}/:attachmentId`, async (_r, context, { slug, attachmentId }) => {
  const s = await scope(context, slug!);
  if (!(await one(s.copy, "SELECT id FROM work_item_attachments WHERE id = ?", attachmentId))) {
    return notFound("attachment");
  }
  await write(context, s.copy, "work_item_attachment", "delete", attachmentId!);
  return null;
});

// Images inside documents
// On edge the editor uploads straight to the app's own server (FileService). These calls only
// report or change upload status, so they are acknowledged; the files are kept (apps/edge:
// EDITOR_FOLDER), and a copied document can share its images.

const ASSETS = "/api/assets/v2/workspaces/:slug";
route("PATCH", `${ASSETS}/:assetId`, () => null);
route("PATCH", `${ASSETS}/projects/:projectId/:assetId`, () => null);
route("POST", `${ASSETS}/:entityId/bulk`, () => null);
route("POST", `${ASSETS}/projects/:projectId/:entityId/bulk`, () => null);
route("GET", `${ASSETS}/check/:assetId`, () => ({ exists: true }));
route("POST", `${ASSETS}/restore/:assetId`, () => null);
route("DELETE", `${ASSETS}/:assetId`, () => null);
route("POST", `${ASSETS}/duplicate-assets/:assetId`, (_r, _c, { assetId }) => ({ asset_id: assetId }));
