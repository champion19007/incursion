/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Estimates on edge, from the synced copy: a project's estimate systems (points, categories or
// time) and their points. Project admins change them (the server checks); projects.estimate turns
// estimating on and work items keep an estimate_point.

import type { TRow } from "@plane/edge-sync";
import { iso } from "./mappers";
import { notFound, one, route, rows, write } from "./router";
import { bodyOf, scope, type TScope } from "./routes";
import { EdgeHttpError } from "./session";

const P = "/api/workspaces/:slug/projects/:projectId/estimates";

const toPoint = (row: TRow, workspaceId: string) => ({
  id: String(row.id),
  key: Number(row.key),
  value: String(row.value),
  description: String(row.description ?? ""),
  workspace: workspaceId,
  project: String(row.project_id),
  estimate: String(row.estimate_id),
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
});

const toEstimate = (row: TRow, points: TRow[], workspaceId: string) => ({
  id: String(row.id),
  name: String(row.name),
  description: String(row.description ?? ""),
  type: String(row.type),
  points: points
    .filter((point) => point.estimate_id === row.id)
    // oxlint-disable-next-line unicorn/no-array-sort -- the web app's target lacks toSorted; filter() already copied
    .sort((a, b) => Number(a.key) - Number(b.key))
    .map((point) => toPoint(point, workspaceId)),
  workspace: workspaceId,
  project: String(row.project_id),
  last_used: row.last_used === 1,
  created_at: iso(row.created_at),
  updated_at: iso(row.updated_at),
  created_by: String(row.created_by),
  updated_by: String(row.created_by),
});

/** Estimates, with their points, matching a WHERE clause on estimates (alias e). */
const estimatesWhere = async (s: TScope, where: string, ...bindings: unknown[]) => {
  const estimates = await rows(
    s.copy,
    `SELECT e.* FROM estimates e WHERE ${where} ORDER BY e.created_at, e.id`,
    ...bindings
  );
  const points = await rows(
    s.copy,
    `SELECT p.* FROM estimate_points p JOIN estimates e ON e.id = p.estimate_id WHERE ${where}`,
    ...bindings
  );
  return estimates.map((estimate) => toEstimate(estimate, points, s.workspace.id));
};

const estimateById = async (s: TScope, estimateId: string) =>
  (await estimatesWhere(s, "e.id = ?", estimateId))[0] ?? notFound("estimate");

route("GET", "/api/workspaces/:slug/estimates", async (_r, context, { slug }) =>
  estimatesWhere(await scope(context, slug!), "1 = 1")
);

route("GET", P, async (_r, context, { slug, projectId }) =>
  estimatesWhere(await scope(context, slug!), "e.project_id = ?", projectId)
);

route("GET", `${P}/:estimateId`, async (_r, context, { slug, estimateId }) =>
  estimateById(await scope(context, slug!), estimateId!)
);

/** Plane's create form: { estimate: { name, type, last_used }, estimate_points: [{ key, value }] }. */
route("POST", P, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const estimate = bodyOf(body.estimate);
  const type = String(estimate.type ?? "").toLowerCase();
  const points = Array.isArray(body.estimate_points) ? body.estimate_points.map(bodyOf) : [];
  if (points.length === 0) throw new EdgeHttpError(400, { error: "Add at least one estimate point." });
  const id = context.newId();
  await write(context, s.copy, "estimate", "create", id, {
    project_id: projectId,
    name: typeof estimate.name === "string" && estimate.name.trim() ? estimate.name : type,
    type,
    last_used: estimate.last_used !== false,
  });
  for (const point of points) {
    // oxlint-disable-next-line no-await-in-loop -- in order, so the points keep the order given
    await write(context, s.copy, "estimate_point", "create", context.newId(), {
      estimate_id: id,
      key: Number(point.key),
      value: String(point.value ?? ""),
    });
  }
  return estimateById(s, id);
});

route("PATCH", `${P}/:estimateId`, async (request, context, { slug, estimateId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const input = body.estimate ? bodyOf(body.estimate) : body;
  const fields = Object.fromEntries(
    Object.entries(input).filter(([key]) => key === "name" || key === "description" || key === "last_used")
  );
  if (Object.keys(fields).length > 0) await write(context, s.copy, "estimate", "update", estimateId!, fields);
  return estimateById(s, estimateId!);
});

route("DELETE", `${P}/:estimateId`, async (_r, context, { slug, estimateId }) => {
  const s = await scope(context, slug!);
  await estimateById(s, estimateId!);
  await write(context, s.copy, "estimate", "delete", estimateId!);
  return null;
});

route("POST", `${P}/:estimateId/estimate-points`, async (request, context, { slug, estimateId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const id = context.newId();
  await write(context, s.copy, "estimate_point", "create", id, {
    estimate_id: estimateId,
    key: Number(body.key),
    value: String(body.value ?? ""),
  });
  const row = await one(s.copy, "SELECT * FROM estimate_points WHERE id = ?", id);
  return row ? toPoint(row, s.workspace.id) : notFound("estimate_point");
});

route("PATCH", `${P}/:estimateId/estimate-points/:pointId`, async (request, context, { slug, pointId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const fields = Object.fromEntries(
    Object.entries(body).filter(([key]) => key === "key" || key === "value" || key === "description")
  );
  if (Object.keys(fields).length > 0) await write(context, s.copy, "estimate_point", "update", pointId!, fields);
  const row = await one(s.copy, "SELECT * FROM estimate_points WHERE id = ?", pointId);
  return row ? toPoint(row, s.workspace.id) : notFound("estimate_point");
});
