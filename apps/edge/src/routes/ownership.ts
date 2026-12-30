// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub, workspaceStub } from "../auth/stub";
import { HttpError, json, normaliseEmail, readJson } from "../http";
import { authenticate, requireWorkspaceAdmin, unwrap } from "./caller";
import { route } from "./router";

// Ownership transfer

const OWNERSHIP = "/api/workspaces/:slug/ownership";

/** Who owns the workspace, and the transfer waiting to be accepted, if any. */
route("GET", OWNERSHIP, async (request, env, params) => {
  const { user, workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  const auth = authStub(env);
  const listed = (await auth.listWorkspaces(user.id)).find((w) => w.id === workspace.id);
  return json({ ownerId: listed?.ownerId ?? null, pending: await auth.pendingOwnershipTransfer(workspace.id) });
});

/** The owner offers the workspace to another of its admins: { userId }. They accept by email. */
route("POST", OWNERSHIP, async (request, env, params) => {
  const { user, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const { userId } = await readJson<{ userId?: unknown }>(request);
  if (typeof userId !== "string" || (await stub.roleFor(userId)) !== 20) {
    throw new HttpError(400, "new_owner_must_be_admin");
  }
  const result = unwrap(
    await authStub(env).requestOwnershipTransfer({
      workspaceId: workspace.id,
      actorId: user.id,
      toUserId: userId,
      appOrigin: env.APP_ORIGIN,
    })
  );
  return json(result, { status: 201 });
});

route("DELETE", OWNERSHIP, async (request, env, params) => {
  const { user, workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  unwrap(await authStub(env).cancelOwnershipTransfer(workspace.id, user.id));
  return new Response(null, { status: 204 });
});

/** The emailed link's page (public/accept-ownership.html) posts here: { token }. */
route("POST", "/api/ownership/accept", async (request, env) => {
  const { user } = await authenticate(request, env);
  const { token } = await readJson<{ token?: unknown }>(request);
  if (typeof token !== "string" || token.length < 20 || token.length > 100) {
    throw new HttpError(400, "invalid_or_expired_link");
  }
  const accepted = unwrap(await authStub(env).acceptOwnershipTransfer(token, user.id));
  await workspaceStub(env, accepted.workspaceId).setOwner(user.id);
  return json(accepted);
});

/** Invites an address with no account yet; it joins by signing up through the link, or once it is proved. */
route("POST", "/api/workspaces/:slug/invites", async (request, env, params) => {
  const { user, workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  const body = await readJson<{ email?: unknown; role?: unknown }>(request);
  const invitation = unwrap(
    await authStub(env).createInvitation({
      workspace,
      email: normaliseEmail(body.email),
      role: Number(body.role ?? 15),
      invitedBy: user.id,
      appOrigin: env.APP_ORIGIN,
    })
  );
  return json({ invitation }, { status: 201 });
});

route("GET", "/api/workspaces/:slug/invites", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  return json({ invitations: await authStub(env).listInvitations(workspace.id) });
});

route("PATCH", "/api/workspaces/:slug/invites/:id", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  const { role } = await readJson<{ role?: unknown }>(request);
  unwrap(await authStub(env).updateInvitationRole(workspace.id, params.id!, role));
  return new Response(null, { status: 204 });
});

route("DELETE", "/api/workspaces/:slug/invites/:id", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!(await authStub(env).deleteInvitation(workspace.id, params.id!))) throw new HttpError(404, "not_found");
  return new Response(null, { status: 204 });
});
