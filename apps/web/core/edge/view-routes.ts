/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Saved project views on the edge backend (phase 3). The copy holds only the views this user
// may see (their own, and public ones), so listing needs no permission logic here.

import { queryWorkItems } from "./issue-query";
import { toView, VIEW_FIELDS } from "./mappers";
import { favoriteIds, notFound, one, route, rows, write } from "./router";
import { fieldsFor, scope, workItemsOf, type TScope } from "./routes";

const P = "/api/workspaces/:slug/projects/:projectId";
const IGNORED = [
  "project",
  "project_id",
  "workspace",
  "id",
  "logo_props",
  "query",
  "query_data",
  "filters",
  "is_locked",
  "owned_by",
];

const viewById = async (s: TScope, viewId: string) => {
  const row = await one(s.copy, "SELECT * FROM views WHERE id = ?", viewId);
  return row
    ? toView(row, { workspaceId: s.workspace.id, favorite: (await favoriteIds(s.copy)).has(viewId) })
    : notFound("view");
};

route("GET", `${P}/views`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const favorites = await favoriteIds(s.copy);
  return (await rows(s.copy, "SELECT * FROM views WHERE project_id = ? ORDER BY name", projectId)).map((row) =>
    toView(row, { workspaceId: s.workspace.id, favorite: favorites.has(String(row.id)) })
  );
});

route("GET", `${P}/views/:viewId`, async (_r, context, { slug, viewId }) =>
  viewById(await scope(context, slug!), viewId!)
);

route("POST", `${P}/views`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const id = context.newId();
  await write(context, s.copy, "view", "create", id, {
    ...fieldsFor(request.body, VIEW_FIELDS, IGNORED),
    project_id: projectId,
  });
  return viewById(s, id);
});

route("PATCH", `${P}/views/:viewId`, async (request, context, { slug, viewId }) => {
  const s = await scope(context, slug!);
  const fields = fieldsFor(request.body, VIEW_FIELDS, IGNORED);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "view", "update", viewId!, fields);
  return viewById(s, viewId!);
});

route("DELETE", `${P}/views/:viewId`, async (_r, context, { slug, viewId }) => {
  const s = await scope(context, slug!);
  await write(context, s.copy, "view", "delete", viewId!);
  return null;
});

// The view's own filters, plus any the page adds.
route("GET", `${P}/views/:viewId/issues`, async (request, context, { slug, projectId, viewId }) => {
  const s = await scope(context, slug!);
  const view = await viewById(s, viewId!);
  const items = await workItemsOf(s.copy, projectId!);
  const own = queryWorkItems(items, { filters: JSON.stringify(view.rich_filters) }).results as typeof items;
  return queryWorkItems(own, request.params);
});
