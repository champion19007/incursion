// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub, workspaceStub } from "../auth/stub";
import type { Env } from "../env";
import { json, normaliseEmail, readJson } from "../http";
import { hasPro } from "../pro";
import { isId } from "../workspace/sync/validate";
import { requireProAdmin, requireWorkspaceAdmin } from "./caller";
import { route } from "./router";

// SCIM 2.0 (user provisioning)

const SCIM_TOKEN = "/api/workspaces/:slug/scim";

route("GET", SCIM_TOKEN, async (request, env, params) => {
  const { workspace } = await requireProAdmin(request, env, params.slug!, "scim");
  return json({ enabled: await authStub(env).hasScimToken(workspace.id) });
});

route("POST", SCIM_TOKEN, async (request, env, params) => {
  const { user, workspace, stub } = await requireProAdmin(request, env, params.slug!, "scim");
  const token = await authStub(env).createScimToken(workspace.id);
  await stub.recordSecurityEvent(user.id, "Made a new SCIM token");
  const origin = new URL(env.APP_ORIGIN).origin;
  return json({ url: `${origin}/api/scim/v2/${workspace.id}`, token }, { status: 201 });
});

route("DELETE", SCIM_TOKEN, async (request, env, params) => {
  const { user, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  await authStub(env).deleteScimToken(workspace.id);
  await stub.recordSecurityEvent(user.id, "Turned SCIM off");
  return new Response(null, { status: 204 });
});

const SCIM_USER = "urn:ietf:params:scim:schemas:core:2.0:User";
const scimJson = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/scim+json" } });
const scimError = (status: number, detail: string) =>
  scimJson({ schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], status: String(status), detail }, status);

const scimUserView = (user: { id: string; email: string; displayName: string }, active: boolean) => ({
  schemas: [SCIM_USER],
  id: user.id,
  userName: user.email,
  displayName: user.displayName,
  name: { formatted: user.displayName },
  emails: [{ value: user.email, primary: true }],
  active,
  meta: { resourceType: "User" },
});

/** The directory's bearer token for this workspace, or a SCIM error response. */
const scimScope = async (request: Request, env: Env, workspaceId: string | undefined) => {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!isId(workspaceId) || !token || !(await authStub(env).checkScimToken(workspaceId!, token))) return null;
  if (!(await hasPro(env, workspaceId!, "scim"))) return null;
  return workspaceStub(env, workspaceId!);
};

const scimNameOf = (input: Record<string, unknown>) => {
  const name = (input.name ?? {}) as Record<string, unknown>;
  return String(
    input.displayName ?? name.formatted ?? [name.givenName, name.familyName].filter(Boolean).join(" ") ?? ""
  );
};

route("GET", "/api/scim/v2/:workspaceId/ServiceProviderConfig", async (request, env, params) => {
  if (!(await scimScope(request, env, params.workspaceId))) return scimError(401, "Invalid token");
  return scimJson({
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer token", description: "Workspace SCIM token" }],
  });
});

route("GET", "/api/scim/v2/:workspaceId/Users", async (request, env, params, url) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const filter = /^userName eq "([^"]+)"$/i.exec(url.searchParams.get("filter") ?? "")?.[1]?.toLowerCase();
  const members = (await stub.scimMembers()).filter((member) => !filter || member.email.toLowerCase() === filter);
  const start = Math.max(1, Number(url.searchParams.get("startIndex")) || 1);
  const count = Math.min(200, Math.max(0, Number(url.searchParams.get("count") ?? 100)));
  const page = members.slice(start - 1, start - 1 + count);
  return scimJson({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: members.length,
    startIndex: start,
    itemsPerPage: page.length,
    Resources: page.map((member) =>
      scimUserView({ id: member.user_id, email: member.email, displayName: member.display_name }, true)
    ),
  });
});

/** An account this workspace's directory may see (workspace-do.ts scimStatus), or null for anyone else's. */
const scimPerson = async (env: Env, stub: ReturnType<typeof workspaceStub>, userId: string | undefined) => {
  const user = await authStub(env).userForScim(userId ?? "");
  const status = user ? await stub.scimStatus(user.id, user.email) : null;
  return user && status ? { user, member: status === "member" } : null;
};

route("GET", "/api/scim/v2/:workspaceId/Users/:userId", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const person = await scimPerson(env, stub, params.userId);
  return person ? scimJson(scimUserView(person.user, person.member)) : scimError(404, "User not found");
});

route("POST", "/api/scim/v2/:workspaceId/Users", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const input = await readJson<Record<string, unknown>>(request);
  const email = normaliseEmail(input.userName ?? (input.emails as { value?: string }[] | undefined)?.[0]?.value);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return scimError(400, "userName must be an email address");
  // Otherwise a directory could add, and later sign out, anyone.
  if (!(await authStub(env).provedDomains(params.workspaceId!)).includes(email.slice(email.lastIndexOf("@") + 1)))
    return scimError(403, "The address must be at a domain this workspace has proved it owns");
  const user = await authStub(env).scimUser(email, scimNameOf(input));
  if (input.active === false) {
    // Logged so the directory can activate them later (scimStatus).
    await stub.recordSecurityEvent("scim", "Added a person, not yet active", user.email);
    return scimJson(scimUserView(user, false), 201);
  }
  const joined = await stub.joinByDomain({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
  });
  if (!joined.ok && joined.code === "already_a_member") return scimError(409, "User already exists");
  await stub.recordSecurityEvent("scim", "Added a person", user.email);
  return scimJson(scimUserView(user, true), 201);
});

/** Activates or deactivates someone (PATCH and PUT both end here). */
const scimSetActive = async (env: Env, stub: ReturnType<typeof workspaceStub>, userId: string, active: boolean) => {
  const person = await scimPerson(env, stub, userId);
  if (!person) return scimError(404, "User not found");
  const { user } = person;
  if (active) {
    await stub.joinByDomain({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    });
    await stub.recordSecurityEvent("scim", "Activated a person", user.email);
  } else {
    const removed = await stub.removeMemberBySystem(user.id);
    if (!removed.ok) return scimError(409, "The workspace's last admin cannot be deactivated");
    // Someone already gone is not this directory's to sign out again.
    if (!person.member) return scimJson(scimUserView(user, false));
    await authStub(env).revokeAllSessions(user.id);
    await stub.recordSecurityEvent("scim", "Deactivated a person and ended their sessions", user.email);
  }
  return scimJson(scimUserView(user, active));
};

route("PATCH", "/api/scim/v2/:workspaceId/Users/:userId", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const input = await readJson<{ Operations?: { op?: string; path?: string; value?: unknown }[] }>(request);
  let active: boolean | undefined;
  for (const operation of input.Operations ?? []) {
    const value = operation.value;
    if (operation.path?.toLowerCase() === "active") active = value === true || value === "true" || value === "True";
    else if (value && typeof value === "object" && "active" in value) {
      const flag = (value as { active: unknown }).active;
      active = flag === true || flag === "true" || flag === "True";
    }
  }
  if (active === undefined) {
    const person = await scimPerson(env, stub, params.userId);
    return person ? scimJson(scimUserView(person.user, person.member)) : scimError(404, "User not found");
  }
  return scimSetActive(env, stub, params.userId ?? "", active);
});

route("PUT", "/api/scim/v2/:workspaceId/Users/:userId", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const input = await readJson<Record<string, unknown>>(request);
  return scimSetActive(env, stub, params.userId ?? "", input.active !== false);
});

route("DELETE", "/api/scim/v2/:workspaceId/Users/:userId", async (request, env, params) => {
  const stub = await scimScope(request, env, params.workspaceId);
  if (!stub) return scimError(401, "Invalid token");
  const response = await scimSetActive(env, stub, params.userId ?? "", false);
  return response.status === 200 ? new Response(null, { status: 204 }) : response;
});
