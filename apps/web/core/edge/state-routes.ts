/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { LABEL_FIELDS, SECTION_FIELDS, STATE_FIELDS, toLabel, toSection, toState } from "./mappers";
import { notFound, one, route, rows, type TEdgeContext, write } from "./router";
import { fieldsFor, scope, type TScope } from "./scope";

// States

const statesOf = async (s: TScope, projectId?: string) =>
  (projectId
    ? await rows(s.copy, "SELECT * FROM states WHERE project_id = ? AND is_triage = 0 ORDER BY sort_order", projectId)
    : await rows(s.copy, "SELECT * FROM states WHERE is_triage = 0 ORDER BY project_id, sort_order")
  ).map((row) => toState(row, { workspaceId: s.workspace.id }));

const stateView = async (s: TScope, stateId: string) => {
  const row = await one(s.copy, "SELECT * FROM states WHERE id = ?", stateId);
  return row ? toState(row, { workspaceId: s.workspace.id }) : notFound("state");
};

route("GET", "/api/workspaces/:slug/states", async (_r, context, { slug }) => statesOf(await scope(context, slug!)));
route("GET", "/api/workspaces/:slug/projects/:projectId/states", async (_r, context, { slug, projectId }) =>
  statesOf(await scope(context, slug!), projectId)
);
route("GET", "/api/workspaces/:slug/projects/:projectId/states/:stateId", async (_r, context, { slug, stateId }) =>
  stateView(await scope(context, slug!), stateId!)
);

route("POST", "/api/workspaces/:slug/projects/:projectId/states", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const id = context.newId();
  await write(context, s.copy, "state", "create", id, {
    ...fieldsFor(request.body, STATE_FIELDS),
    project_id: projectId,
  });
  return stateView(s, id);
});

const updateState = async (request: { body: unknown }, context: TEdgeContext, slug: string, stateId: string) => {
  const s = await scope(context, slug);
  const fields = fieldsFor(request.body, STATE_FIELDS, ["project_id", "workspace_id", "id"]);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "state", "update", stateId, fields);
  return stateView(s, stateId);
};
route("PATCH", "/api/workspaces/:slug/projects/:projectId/states/:stateId", (request, context, params) =>
  updateState(request, context, params.slug!, params.stateId!)
);
route("PUT", "/api/workspaces/:slug/projects/:projectId/states/:stateId", (request, context, params) =>
  updateState(request, context, params.slug!, params.stateId!)
);
route("POST", "/api/workspaces/:slug/projects/:projectId/states/:stateId/mark-default", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "state", "update", params.stateId!, { is_default: true });
  return stateView(s, params.stateId!);
});
route("DELETE", "/api/workspaces/:slug/projects/:projectId/states/:stateId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "state", "delete", params.stateId!);
  return null;
});

// Labels

const labelsOf = async (s: TScope, projectId?: string) =>
  (projectId
    ? await rows(s.copy, "SELECT * FROM labels WHERE project_id = ? ORDER BY sort_order", projectId)
    : await rows(s.copy, "SELECT * FROM labels ORDER BY project_id, sort_order")
  ).map((row) => toLabel(row, { workspaceId: s.workspace.id }));

const labelView = async (s: TScope, labelId: string) => {
  const row = await one(s.copy, "SELECT * FROM labels WHERE id = ?", labelId);
  return row ? toLabel(row, { workspaceId: s.workspace.id }) : notFound("label");
};

route("GET", "/api/workspaces/:slug/labels", async (_r, context, { slug }) => labelsOf(await scope(context, slug!)));
route("GET", "/api/workspaces/:slug/projects/:projectId/issue-labels", async (_r, context, { slug, projectId }) =>
  labelsOf(await scope(context, slug!), projectId)
);
route(
  "POST",
  "/api/workspaces/:slug/projects/:projectId/issue-labels",
  async (request, context, { slug, projectId }) => {
    const s = await scope(context, slug!);
    const id = context.newId();
    await write(context, s.copy, "label", "create", id, {
      ...fieldsFor(request.body, LABEL_FIELDS, ["parent"]),
      project_id: projectId,
    });
    return labelView(s, id);
  }
);
route("PATCH", "/api/workspaces/:slug/projects/:projectId/issue-labels/:labelId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const fields = fieldsFor(request.body, LABEL_FIELDS, ["parent", "project_id", "workspace_id", "id"]);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "label", "update", params.labelId!, fields);
  return labelView(s, params.labelId!);
});
route("DELETE", "/api/workspaces/:slug/projects/:projectId/issue-labels/:labelId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "label", "delete", params.labelId!);
  return null;
});

// Sections

const sectionsOf = async (s: TScope, projectId: string) =>
  (await rows(s.copy, "SELECT * FROM sections WHERE project_id = ? ORDER BY sort_order, created_at", projectId)).map(
    (row) => toSection(row, { workspaceId: s.workspace.id })
  );

const sectionView = async (s: TScope, sectionId: string) => {
  const row = await one(s.copy, "SELECT * FROM sections WHERE id = ?", sectionId);
  return row ? toSection(row, { workspaceId: s.workspace.id }) : notFound("section");
};

route("GET", "/api/workspaces/:slug/projects/:projectId/sections", async (_r, context, { slug, projectId }) =>
  sectionsOf(await scope(context, slug!), projectId!)
);
route("POST", "/api/workspaces/:slug/projects/:projectId/sections", async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const id = context.newId();
  await write(context, s.copy, "section", "create", id, {
    ...fieldsFor(request.body, SECTION_FIELDS),
    project_id: projectId,
  });
  return sectionView(s, id);
});
route("PATCH", "/api/workspaces/:slug/projects/:projectId/sections/:sectionId", async (request, context, params) => {
  const s = await scope(context, params.slug!);
  const fields = fieldsFor(request.body, SECTION_FIELDS, ["project_id", "workspace_id", "id"]);
  if (Object.keys(fields).length > 0) await write(context, s.copy, "section", "update", params.sectionId!, fields);
  return sectionView(s, params.sectionId!);
});
route("DELETE", "/api/workspaces/:slug/projects/:projectId/sections/:sectionId", async (_r, context, params) => {
  const s = await scope(context, params.slug!);
  await write(context, s.copy, "section", "delete", params.sectionId!);
  return null;
});
