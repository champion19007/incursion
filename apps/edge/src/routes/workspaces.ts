// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { type TUser, type TWorkspaceMode, WORKSPACE_MODES } from "../auth/auth-do";
import { authStub, workspaceStub } from "../auth/stub";
import type { Env } from "../env";
import { HttpError, json, normaliseEmail, normaliseSlug, readJson } from "../http";
import { authenticate, isProvisioner, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

// Workspaces

const RESERVED_SLUGS = new Set(["api", "spaces", "collaboration"]);

route("GET", "/api/workspaces", async (request, env) => {
  const { user } = await authenticate(request, env);
  return json({ workspaces: await authStub(env).listWorkspaces(user.id) });
});

const asMember = ({ id, email, displayName, avatarUrl }: TUser) => ({ id, email, displayName, avatarUrl });

/** Registers a workspace and opens its object, or leaves nothing behind. */
const openWorkspace = async (env: Env, owner: TUser, slug: string, name: string) => {
  const auth = authStub(env);
  const workspace = unwrap(await auth.registerWorkspace({ slug, name, ownerId: owner.id }));
  try {
    unwrap(await workspaceStub(env, workspace.id).init({ workspace, owner: asMember(owner) }));
  } catch (error) {
    await auth.unregisterWorkspace(workspace.id);
    throw error;
  }
  return workspace;
};

/**
 * Provisioning (docs/operations.md): a server you run makes a workspace for someone, and gets a token
 * for it. The token belongs to a new service account that is in this workspace only, never to the
 * owner, whose own token would open every workspace they have.
 */
route("POST", "/api/provision/workspaces", async (request, env) => {
  if (!isProvisioner(request, env)) throw new HttpError(403, "invalid_provisioning_key");
  const body = await readJson<{
    name?: unknown;
    owner?: { email?: unknown; displayName?: unknown };
    service?: unknown;
  }>(request);
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) throw new HttpError(400, "name_required");
  const service = typeof body.service === "string" ? body.service.trim().slice(0, 64) : "";
  if (!service) throw new HttpError(400, "service_required");
  const auth = authStub(env);
  const owner = unwrap(
    await auth.provisionUser({
      email: normaliseEmail(body.owner?.email),
      displayName: String(body.owner?.displayName ?? ""),
    })
  );
  // Always a random ending: names are not unique, and a guessable address would show who uses this.
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  const slug = normaliseSlug([base, crypto.randomUUID().slice(0, 8)].filter(Boolean).join("-").replace(/-{2,}/g, "-"));
  const workspace = await openWorkspace(env, owner, slug, name);
  const stub = workspaceStub(env, workspace.id);
  try {
    // .invalid can never receive mail (RFC 2606), so nobody can sign in as the service account.
    const bot = unwrap(
      await auth.provisionUser({ email: `service-${crypto.randomUUID()}@service.invalid`, displayName: service })
    );
    unwrap(await stub.addMember(owner.id, asMember(bot), 20));
    const { token } = unwrap(
      await auth.createApiToken(bot.id, { label: service, description: "Made by provisioning", expiresAt: null })
    );
    return json({ workspace, owner: { id: owner.id }, token }, { status: 201 });
  } catch (error) {
    await stub.deleteWorkspace(owner.id);
    throw error;
  }
});

route("POST", "/api/workspaces", async (request, env) => {
  const { user } = await authenticate(request, env);
  const auth = authStub(env);
  // Instance settings can keep workspace creation to instance admins (a guardrail, not a limit).
  if (!user.isInstanceAdmin && (await auth.instanceSettings()).workspaceCreation === "admins")
    throw new HttpError(403, "workspace_creation_admins_only");
  const body = await readJson<{ slug?: unknown; name?: unknown; mode?: unknown }>(request);
  const slug = normaliseSlug(body.slug);
  // Addresses the server itself answers can never be workspace names.
  if (RESERVED_SLUGS.has(slug)) throw new HttpError(400, "slug_reserved");
  // The answer to "does your team work in sprints?" at creation (optional).
  if (body.mode !== undefined && !WORKSPACE_MODES.includes(body.mode as TWorkspaceMode))
    throw new HttpError(400, "invalid_mode");
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : slug;
  const workspace = await openWorkspace(env, user, slug, name);
  const mode = (body.mode as TWorkspaceMode | undefined) ?? "combined";
  if (body.mode !== undefined) await auth.setWorkspaceMode(workspace.id, mode);
  return json({ workspace: { ...workspace, mode, role: 20 } }, { status: 201 });
});

route("GET", "/api/workspaces/:slug", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json(unwrap(await stub.info(user.id)));
});

/** Settings > General (admins): { name?, logoUrl?, mode? }; the logo must be this workspace's own upload. */
route("PATCH", "/api/workspaces/:slug", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const role = await stub.roleFor(user.id);
  if (role === null) throw new HttpError(403, "not_a_member");
  if (role !== 20) throw new HttpError(403, "admin_required");
  const body = await readJson<{ name?: unknown; logoUrl?: unknown; mode?: unknown }>(request);
  if (body.mode !== undefined && !WORKSPACE_MODES.includes(body.mode as TWorkspaceMode))
    throw new HttpError(400, "invalid_mode");
  const updated = typeof body.name === "string" ? unwrap(await stub.renameWorkspace(user.id, body.name)) : workspace;
  if (typeof body.logoUrl === "string") {
    const own = `/api/assets/v2/workspaces/${workspace.slug}/`;
    if (
      body.logoUrl !== "" &&
      !(body.logoUrl.startsWith(own) && body.logoUrl.length < 400 && !body.logoUrl.includes(".."))
    )
      throw new HttpError(400, "invalid_logo");
    await authStub(env).setWorkspaceLogo(workspace.id, body.logoUrl);
  }
  if (body.mode !== undefined) await authStub(env).setWorkspaceMode(workspace.id, body.mode as TWorkspaceMode);
  const listed = (await authStub(env).listWorkspaces(user.id)).find((w) => w.id === workspace.id);
  return json({
    workspace: { ...updated, logoUrl: listed?.logoUrl ?? "", mode: listed?.mode ?? "combined", role: 20 },
  });
});

/** Deletes the workspace and everything in it (workspace-do.ts deleteWorkspace). */
route("DELETE", "/api/workspaces/:slug", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.deleteWorkspace(user.id));
  await env.CUSTOMERS?.forget(workspace.id);
  return new Response(null, { status: 204 });
});

route("GET", "/api/workspaces/:slug/members", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  return json({ members: unwrap(await stub.listMembers(user.id)) });
});

route("POST", "/api/workspaces/:slug/members", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ email?: unknown; role?: unknown; displayName?: unknown }>(request);
  // Check the actor before looking the address up, so non-admins cannot probe for accounts.
  const actorRole = await stub.roleFor(user.id);
  if (actorRole === null) throw new HttpError(403, "not_a_member");
  if (actorRole !== 20) throw new HttpError(403, "admin_required");
  const email = normaliseEmail(body.email);
  // Existing accounts only (others are invited by email), unless a trusted server vouches for the address.
  const invitee = isProvisioner(request, env)
    ? unwrap(await authStub(env).provisionUser({ email, displayName: String(body.displayName ?? "") }))
    : await authStub(env).findUserByEmail(email);
  if (!invitee) throw new HttpError(404, "user_not_found");
  const member = unwrap(await stub.addMember(user.id, asMember(invitee), body.role));
  // An invitation still waiting would let them back in after being removed.
  await authStub(env).deleteInvitation(workspace.id, email);
  return json({ member }, { status: 201 });
});

route("PATCH", "/api/workspaces/:slug/members/:userId", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  const body = await readJson<{ role?: unknown }>(request);
  return json({ member: unwrap(await stub.updateMemberRole(user.id, params.userId!, body.role)) });
});

route("DELETE", "/api/workspaces/:slug/members/:userId", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.removeMember(user.id, params.userId!));
  return json({ ok: true });
});

route("POST", "/api/workspaces/:slug/leave", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { stub } = await resolveWorkspace(env, params.slug!);
  unwrap(await stub.leave(user.id));
  return json({ ok: true });
});
