// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub, workspaceStub } from "../auth/stub";
import { HttpError, json, readJson } from "../http";
import { normalizeCommentFields, normalizeWorkItemFields } from "../workspace/rest";
import { authenticate, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

// REST API (v1)

/**
 * The row a REST v1 update or delete names, refused (404) unless it is in the path's project and,
 * for a comment, on the path's work item. The sync engine then checks the caller's role on it.
 */
const restRowId = async (
  stub: ReturnType<typeof workspaceStub>,
  actorId: string,
  entity: "comment" | "label" | "cycle" | "module",
  params: Record<string, string>,
  entityId: string | undefined
) => {
  const pid = await stub.resolveProjectId(actorId, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  let itemId: string | undefined;
  if (entity === "comment") {
    itemId = (await stub.resolveWorkItemId(pid, params.workItemId!)) ?? undefined;
    if (!itemId) throw new HttpError(404, "work_item_not_found");
  }
  if (!entityId || !(await stub.restRowIn(entity, entityId, pid, itemId))) throw new HttpError(404, "not_found");
  return entityId;
};

// Workspaces and auth info
route("GET", "/api/v1/workspaces{/}?", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ workspaces: await authStub(env).listWorkspaces(user.id) });
});

route("GET", "/api/v1/workspaces/:slug{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.info(user.id)));
});

route("GET", "/api/v1/workspaces/:slug/members{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ members: unwrap(await stub.listMembers(user.id)) });
});

route("GET", "/api/v1/users/me{/}?", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ user });
});

// Projects
route("GET", "/api/v1/workspaces/:slug/projects{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListProjects(user.id)));
});

route("POST", "/api/v1/workspaces/:slug/projects{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = {
    name: body.name,
    identifier: body.identifier,
    description: body.description ?? "",
    network: body.network ?? 2,
  };
  return json(unwrap(await stub.restSubmitOp(user.id, "project", "create", id, fields)), { status: 201 });
});

route("GET", "/api/v1/workspaces/:slug/projects/:projectId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restGetProject(user.id, params.projectId!)));
});

route("PATCH", "/api/v1/workspaces/:slug/projects/:projectId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await stub.restSubmitOp(user.id, "project", "update", pid, body)));
});

route("DELETE", "/api/v1/workspaces/:slug/projects/:projectId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  return json(unwrap(await stub.restSubmitOp(user.id, "project", "delete", pid, {})));
});

route("GET", "/api/v1/workspaces/:slug/projects/:projectId/members{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListProjectMembers(user.id, params.projectId!)));
});

/** Adds a workspace member to the project (project admins): { user_id, role }. */
route("POST", "/api/v1/workspaces/:slug/projects/:projectId/members{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const projectId = await stub.resolveProjectId(user.id, params.projectId!);
  if (!projectId) throw new HttpError(404, "project_not_found");
  const { user_id, role } = await readJson<{ user_id?: unknown; role?: unknown }>(request);
  const fields = { project_id: projectId, user_id, role: role ?? 15 };
  return json(unwrap(await stub.restSubmitOp(user.id, "project_member", "create", crypto.randomUUID(), fields)), {
    status: 201,
  });
});

// Work items / Issues (supports both /work-items and /issues)
for (const itemSegment of ["work-items", "issues"]) {
  route("GET", `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}{/}?`, async (request, env, params, url) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    const filters = Object.fromEntries(url.searchParams.entries());
    return json(unwrap(await stub.restListWorkItems(user.id, params.projectId!, filters)));
  });

  route("POST", `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}{/}?`, async (request, env, params) => {
    const { user } = await authenticate(request, env);
    const { stub } = await resolveWorkspace(env, params.slug!);
    const pid = await stub.resolveProjectId(user.id, params.projectId!);
    if (!pid) throw new HttpError(404, "project_not_found");
    const body = await readJson<Record<string, unknown>>(request);
    const id = crypto.randomUUID();
    const fields = normalizeWorkItemFields(body, pid);
    return json(unwrap(await stub.restSubmitOp(user.id, "work_item", "create", id, fields)), { status: 201 });
  });

  route(
    "GET",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      return json(unwrap(await stub.restGetWorkItem(user.id, params.projectId!, params.workItemId!)));
    }
  );

  route(
    "PATCH",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      const pid = await stub.resolveProjectId(user.id, params.projectId!);
      if (!pid) throw new HttpError(404, "project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, params.workItemId!);
      if (!itemId) throw new HttpError(404, "work_item_not_found");
      const body = await readJson<Record<string, unknown>>(request);
      const fields = normalizeWorkItemFields(body, pid);
      delete fields.project_id;
      return json(unwrap(await stub.restSubmitOp(user.id, "work_item", "update", itemId, fields)));
    }
  );

  route(
    "DELETE",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      const pid = await stub.resolveProjectId(user.id, params.projectId!);
      if (!pid) throw new HttpError(404, "project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, params.workItemId!);
      if (!itemId) throw new HttpError(404, "work_item_not_found");
      return json(unwrap(await stub.restSubmitOp(user.id, "work_item", "delete", itemId, {})));
    }
  );

  // Comments
  route(
    "GET",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId/comments{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      return json(unwrap(await stub.restListComments(user.id, params.projectId!, params.workItemId!)));
    }
  );

  route(
    "POST",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId/comments{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      const pid = await stub.resolveProjectId(user.id, params.projectId!);
      if (!pid) throw new HttpError(404, "project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, params.workItemId!);
      if (!itemId) throw new HttpError(404, "work_item_not_found");
      const body = await readJson<Record<string, unknown>>(request);
      const id = crypto.randomUUID();
      const fields = normalizeCommentFields(body, itemId);
      return json(unwrap(await stub.restSubmitOp(user.id, "comment", "create", id, fields)), { status: 201 });
    }
  );

  route(
    "PATCH",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId/comments/:commentId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      const body = await readJson<Record<string, unknown>>(request);
      const fields = normalizeCommentFields(body, "");
      delete fields.work_item_id;
      return json(
        unwrap(
          await stub.restSubmitOp(
            user.id,
            "comment",
            "update",
            await restRowId(stub, user.id, "comment", params, params.commentId),
            fields
          )
        )
      );
    }
  );

  route(
    "DELETE",
    `/api/v1/workspaces/:slug/projects/:projectId/${itemSegment}/:workItemId/comments/:commentId{/}?`,
    async (request, env, params) => {
      const { user } = await authenticate(request, env);
      const { stub } = await resolveWorkspace(env, params.slug!);
      return json(
        unwrap(
          await stub.restSubmitOp(
            user.id,
            "comment",
            "delete",
            await restRowId(stub, user.id, "comment", params, params.commentId),
            {}
          )
        )
      );
    }
  );
}

route("GET", "/api/v1/workspaces/:slug/projects/:projectId/states{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListStates(user.id, params.projectId!)));
});

route("POST", "/api/v1/workspaces/:slug/projects/:projectId/states{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = { project_id: pid, ...body };
  return json(unwrap(await stub.restSubmitOp(user.id, "state", "create", id, fields)), { status: 201 });
});

// Labels
route("GET", "/api/v1/workspaces/:slug/projects/:projectId/labels{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListLabels(user.id, params.projectId!)));
});

route("POST", "/api/v1/workspaces/:slug/projects/:projectId/labels{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = { project_id: pid, name: body.name, color: body.color };
  return json(unwrap(await stub.restSubmitOp(user.id, "label", "create", id, fields)), { status: 201 });
});

route("PATCH", "/api/v1/workspaces/:slug/projects/:projectId/labels/:labelId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<Record<string, unknown>>(request);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "label",
        "update",
        await restRowId(stub, user.id, "label", params, params.labelId),
        body
      )
    )
  );
});

route("DELETE", "/api/v1/workspaces/:slug/projects/:projectId/labels/:labelId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "label",
        "delete",
        await restRowId(stub, user.id, "label", params, params.labelId),
        {}
      )
    )
  );
});

// Cycles
route("GET", "/api/v1/workspaces/:slug/projects/:projectId/cycles{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListCycles(user.id, params.projectId!)));
});

route("POST", "/api/v1/workspaces/:slug/projects/:projectId/cycles{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = { project_id: pid, ...body };
  return json(unwrap(await stub.restSubmitOp(user.id, "cycle", "create", id, fields)), { status: 201 });
});

route("PATCH", "/api/v1/workspaces/:slug/projects/:projectId/cycles/:cycleId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<Record<string, unknown>>(request);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "cycle",
        "update",
        await restRowId(stub, user.id, "cycle", params, params.cycleId),
        body
      )
    )
  );
});

route("DELETE", "/api/v1/workspaces/:slug/projects/:projectId/cycles/:cycleId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "cycle",
        "delete",
        await restRowId(stub, user.id, "cycle", params, params.cycleId),
        {}
      )
    )
  );
});

// Modules
route("GET", "/api/v1/workspaces/:slug/projects/:projectId/modules{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.restListModules(user.id, params.projectId!)));
});

route("POST", "/api/v1/workspaces/:slug/projects/:projectId/modules{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const pid = await stub.resolveProjectId(user.id, params.projectId!);
  if (!pid) throw new HttpError(404, "project_not_found");
  const body = await readJson<Record<string, unknown>>(request);
  const id = crypto.randomUUID();
  const fields = { project_id: pid, ...body };
  return json(unwrap(await stub.restSubmitOp(user.id, "module", "create", id, fields)), { status: 201 });
});

route("PATCH", "/api/v1/workspaces/:slug/projects/:projectId/modules/:moduleId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<Record<string, unknown>>(request);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "module",
        "update",
        await restRowId(stub, user.id, "module", params, params.moduleId),
        body
      )
    )
  );
});

route("DELETE", "/api/v1/workspaces/:slug/projects/:projectId/modules/:moduleId{/}?", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(
    unwrap(
      await stub.restSubmitOp(
        user.id,
        "module",
        "delete",
        await restRowId(stub, user.id, "module", params, params.moduleId),
        {}
      )
    )
  );
});
