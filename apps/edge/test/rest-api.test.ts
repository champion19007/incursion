// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations and assertions must run in order */

// Public REST API (v1) tests: exercising CRUD on workspaces, projects, work items, comments,
// labels, states, cycles, and modules with personal API tokens (Bearer auth).

import { describe, expect, it } from "vitest";
import { ROLE } from "../src/workspace/permissions";
import { addMember, call, callJson, createWorkspace, signup, type TTestUser } from "./helpers";

type TToken = { id: string; label: string; token?: string };

const makeToken = async (user: TTestUser, label = "CI Token") => {
  const res = await callJson<TToken>("/api/users/api-tokens/", {
    token: user.token,
    body: { label, description: "Automated API tests", expired_at: null },
  });
  expect(res.status).toBe(201);
  return res.body.token!;
};

describe("public REST API on API tokens", () => {
  it("authenticates with a personal API token and supports workspaces and users endpoints", async () => {
    const owner = await signup("owner");
    const workspace = await createWorkspace(owner, "test-ws");
    const apiToken = await makeToken(owner);

    // GET /api/v1/users/me
    const meRes = await callJson<{ user: { id: string; email: string } }>("/api/v1/users/me", {
      token: apiToken,
      origin: null,
    });
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.id).toBe(owner.id);

    // GET /api/v1/workspaces
    const wsListRes = await callJson<{ workspaces: Array<{ id: string; slug: string }> }>("/api/v1/workspaces", {
      token: apiToken,
      origin: null,
    });
    expect(wsListRes.status).toBe(200);
    expect(wsListRes.body.workspaces.some((w) => w.slug === workspace.slug)).toBe(true);

    // GET /api/v1/workspaces/:slug
    const wsInfoRes = await callJson<{ workspace: { slug: string }; role: number }>(
      `/api/v1/workspaces/${workspace.slug}`,
      { token: apiToken, origin: null }
    );
    expect(wsInfoRes.status).toBe(200);
    expect(wsInfoRes.body.workspace.slug).toBe(workspace.slug);

    // GET /api/v1/workspaces/:slug/members
    const membersRes = await callJson<{ members: Array<{ userId: string }> }>(
      `/api/v1/workspaces/${workspace.slug}/members`,
      { token: apiToken, origin: null }
    );
    expect(membersRes.status).toBe(200);
    expect(membersRes.body.members.some((m) => m.userId === owner.id)).toBe(true);
  });

  it("handles projects CRUD: create, list, retrieve by UUID and identifier, update, and delete", async () => {
    const owner = await signup("owner");
    const workspace = await createWorkspace(owner);
    const apiToken = await makeToken(owner);

    // POST project
    const createProjectRes = await callJson<{ id: string; identifier: string; name: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects`,
      {
        token: apiToken,
        origin: null,
        body: { name: "Backend Project", identifier: "BACK", description: "API tests" },
      }
    );
    expect(createProjectRes.status).toBe(201);
    expect(createProjectRes.body.name).toBe("Backend Project");
    expect(createProjectRes.body.identifier).toBe("BACK");
    const projectId = createProjectRes.body.id;

    // GET projects list
    const listRes = await callJson<Array<{ id: string; name: string }>>(
      `/api/v1/workspaces/${workspace.slug}/projects`,
      { token: apiToken, origin: null }
    );
    expect(listRes.status).toBe(200);
    expect(listRes.body.some((p) => p.id === projectId)).toBe(true);

    // GET project by UUID
    const getByIdRes = await callJson<{ id: string; name: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}`,
      { token: apiToken, origin: null }
    );
    expect(getByIdRes.status).toBe(200);
    expect(getByIdRes.body.id).toBe(projectId);

    // GET project by identifier ("BACK")
    const getByIdentifierRes = await callJson<{ id: string; name: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/BACK`,
      { token: apiToken, origin: null }
    );
    expect(getByIdentifierRes.status).toBe(200);
    expect(getByIdentifierRes.body.id).toBe(projectId);

    // PATCH project
    const updateRes = await callJson<{ description: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}`,
      {
        method: "PATCH",
        token: apiToken,
        origin: null,
        body: { description: "Updated description" },
      }
    );
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.description).toBe("Updated description");

    // DELETE project
    const deleteRes = await callJson<{ id: string }>(`/api/v1/workspaces/${workspace.slug}/projects/${projectId}`, {
      method: "DELETE",
      token: apiToken,
      origin: null,
    });
    expect(deleteRes.status).toBe(200);

    // GET project returns 404 after deletion
    const getDeleted = await call(`/api/v1/workspaces/${workspace.slug}/projects/${projectId}`, {
      token: apiToken,
      origin: null,
    });
    expect(getDeleted.status).toBe(404);
  });

  it("handles work items (issues) and comments end to end", async () => {
    const owner = await signup("owner");
    const workspace = await createWorkspace(owner);
    const apiToken = await makeToken(owner);

    // Create a project first
    const projRes = await callJson<{ id: string }>(`/api/v1/workspaces/${workspace.slug}/projects`, {
      token: apiToken,
      origin: null,
      body: { name: "Issue Project", identifier: "ISS" },
    });
    const projectId = projRes.body.id;

    // Get default states
    const statesRes = await callJson<Array<{ id: string; name: string; is_default: number }>>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/states`,
      { token: apiToken, origin: null }
    );
    expect(statesRes.status).toBe(200);
    expect(statesRes.body.length).toBeGreaterThan(0);

    // Create work item via /work-items
    const createItemRes = await callJson<{ id: string; name: string; sequence_id: number; priority: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items`,
      {
        token: apiToken,
        origin: null,
        body: {
          name: "Implement REST API",
          priority: "urgent",
          description: "Full test suite for API tokens",
        },
      }
    );
    expect(createItemRes.status).toBe(201);
    expect(createItemRes.body.name).toBe("Implement REST API");
    expect(createItemRes.body.priority).toBe("urgent");
    expect(createItemRes.body.sequence_id).toBe(1);
    const itemId = createItemRes.body.id;

    // Retrieve by UUID
    const getByUuid = await callJson<{ id: string; name: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}`,
      { token: apiToken, origin: null }
    );
    expect(getByUuid.status).toBe(200);
    expect(getByUuid.body.id).toBe(itemId);

    // Retrieve by sequence number (1)
    const getBySeq = await callJson<{ id: string; sequence_id: number }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/1`,
      { token: apiToken, origin: null }
    );
    expect(getBySeq.status).toBe(200);
    expect(getBySeq.body.sequence_id).toBe(1);

    // Also accessible under /issues alias
    const getViaIssues = await callJson<{ id: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/issues/${itemId}`,
      { token: apiToken, origin: null }
    );
    expect(getViaIssues.status).toBe(200);
    expect(getViaIssues.body.id).toBe(itemId);

    // List work items with query filtering
    const listItems = await callJson<Array<{ id: string }>>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items?priority=urgent`,
      { token: apiToken, origin: null }
    );
    expect(listItems.status).toBe(200);
    expect(listItems.body.some((i) => i.id === itemId)).toBe(true);

    // Update work item (PATCH)
    const updateItemRes = await callJson<{ priority: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}`,
      {
        method: "PATCH",
        token: apiToken,
        origin: null,
        body: { priority: "medium" },
      }
    );
    expect(updateItemRes.status).toBe(200);
    expect(updateItemRes.body.priority).toBe("medium");

    // Add a comment to the work item
    const addCommentRes = await callJson<{ id: string; body_html: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}/comments`,
      {
        token: apiToken,
        origin: null,
        body: { comment: "Looks great, ready to ship." },
      }
    );
    expect(addCommentRes.status).toBe(201);
    expect(addCommentRes.body.body_html).toContain("ready to ship");
    const commentId = addCommentRes.body.id;

    // List comments
    const listCommentsRes = await callJson<Array<{ id: string; body_html: string }>>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}/comments`,
      { token: apiToken, origin: null }
    );
    expect(listCommentsRes.status).toBe(200);
    expect(listCommentsRes.body.some((c) => c.id === commentId)).toBe(true);

    // Update comment (PATCH)
    const updateCommentRes = await callJson<{ body_html: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}/comments/${commentId}`,
      {
        method: "PATCH",
        token: apiToken,
        origin: null,
        body: { comment: "Updated comment text." },
      }
    );
    expect(updateCommentRes.status).toBe(200);
    expect(updateCommentRes.body.body_html).toContain("Updated comment text");

    // Delete comment
    const delComment = await callJson<{ id: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}/comments/${commentId}`,
      { method: "DELETE", token: apiToken, origin: null }
    );
    expect(delComment.status).toBe(200);

    // Comments list is now empty
    const commentsAfterDel = await callJson<Array<{ id: string }>>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}/comments`,
      { token: apiToken, origin: null }
    );
    expect(commentsAfterDel.body).toHaveLength(0);

    // Delete work item
    const delItem = await callJson<{ id: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}`,
      { method: "DELETE", token: apiToken, origin: null }
    );
    expect(delItem.status).toBe(200);

    // Item not found after deletion
    const itemGone = await call(`/api/v1/workspaces/${workspace.slug}/projects/${projectId}/work-items/${itemId}`, {
      token: apiToken,
      origin: null,
    });
    expect(itemGone.status).toBe(404);
  });

  it("manages labels, cycles and modules via REST", async () => {
    const owner = await signup("owner");
    const workspace = await createWorkspace(owner);
    const apiToken = await makeToken(owner);

    const projRes = await callJson<{ id: string }>(`/api/v1/workspaces/${workspace.slug}/projects`, {
      token: apiToken,
      origin: null,
      body: { name: "Planning Project", identifier: "PLAN" },
    });
    const projectId = projRes.body.id;

    // Create label
    const labelRes = await callJson<{ id: string; name: string; color: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/labels`,
      {
        token: apiToken,
        origin: null,
        body: { name: "Bug", color: "#ff0000" },
      }
    );
    expect(labelRes.status).toBe(201);
    expect(labelRes.body.name).toBe("Bug");
    const labelId = labelRes.body.id;

    // List labels
    const labelsList = await callJson<Array<{ id: string }>>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/labels`,
      { token: apiToken, origin: null }
    );
    expect(labelsList.body.some((l) => l.id === labelId)).toBe(true);

    // Create cycle
    const cycleRes = await callJson<{ id: string; name: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/cycles`,
      {
        token: apiToken,
        origin: null,
        body: { name: "Sprint 1", description: "First sprint" },
      }
    );
    expect(cycleRes.status).toBe(201);
    expect(cycleRes.body.name).toBe("Sprint 1");
    const cycleId = cycleRes.body.id;

    // List cycles
    const cyclesList = await callJson<Array<{ id: string }>>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/cycles`,
      { token: apiToken, origin: null }
    );
    expect(cyclesList.body.some((c) => c.id === cycleId)).toBe(true);

    // Create module
    const moduleRes = await callJson<{ id: string; name: string }>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/modules`,
      {
        token: apiToken,
        origin: null,
        body: { name: "Auth Module", status: "in-progress" },
      }
    );
    expect(moduleRes.status).toBe(201);
    expect(moduleRes.body.name).toBe("Auth Module");
    const moduleId = moduleRes.body.id;

    // List modules
    const modulesList = await callJson<Array<{ id: string }>>(
      `/api/v1/workspaces/${workspace.slug}/projects/${projectId}/modules`,
      { token: apiToken, origin: null }
    );
    expect(modulesList.body.some((m) => m.id === moduleId)).toBe(true);

    // Delete cycle and module
    expect(
      (
        await callJson(`/api/v1/workspaces/${workspace.slug}/projects/${projectId}/cycles/${cycleId}`, {
          method: "DELETE",
          token: apiToken,
          origin: null,
        })
      ).status
    ).toBe(200);

    expect(
      (
        await callJson(`/api/v1/workspaces/${workspace.slug}/projects/${projectId}/modules/${moduleId}`, {
          method: "DELETE",
          token: apiToken,
          origin: null,
        })
      ).status
    ).toBe(200);
  });

  it("enforces permissions: outsider gets 403, guest cannot create project", async () => {
    const owner = await signup("owner");
    const outsider = await signup("outsider");
    const guest = await signup("guest");
    const workspace = await createWorkspace(owner);

    await addMember(workspace.slug, owner, guest, ROLE.GUEST);

    const ownerToken = await makeToken(owner, "Owner Token");
    const outsiderToken = await makeToken(outsider, "Outsider Token");
    const guestToken = await makeToken(guest, "Guest Token");

    // Owner can access workspace
    const ownerWs = await call(`/api/v1/workspaces/${workspace.slug}`, {
      token: ownerToken,
      origin: null,
    });
    expect(ownerWs.status).toBe(200);

    // Outsider cannot access workspace
    const outsiderWs = await call(`/api/v1/workspaces/${workspace.slug}`, {
      token: outsiderToken,
      origin: null,
    });
    expect(outsiderWs.status).toBe(403);

    // Outsider cannot list projects
    const outsiderProjects = await call(`/api/v1/workspaces/${workspace.slug}/projects`, {
      token: outsiderToken,
      origin: null,
    });
    expect(outsiderProjects.status).toBe(403);

    // Guest cannot create a project
    const guestCreate = await call(`/api/v1/workspaces/${workspace.slug}/projects`, {
      method: "POST",
      token: guestToken,
      origin: null,
      body: { name: "Hacked Project", identifier: "HACK" },
    });
    expect(guestCreate.status).toBe(403);

    // Invalid token returns 401
    const invalidTokenRes = await call(`/api/v1/workspaces/${workspace.slug}/projects`, {
      token: "qq_invalidtoken123456789012345678901234567890",
      origin: null,
    });
    expect(invalidTokenRes.status).toBe(401);
  });
});
