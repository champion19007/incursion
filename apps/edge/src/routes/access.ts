// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub, workspaceStub } from "../auth/stub";
import { HttpError, json, readJson } from "../http";
import { checkAccess, requirePro } from "../pro";
import { fail } from "../sql";
import {
  authenticate,
  authenticateSession,
  clientIp,
  provedEmail,
  requireProAdmin,
  requireWorkspaceAdmin,
  resolveWorkspace,
  unwrap,
} from "./caller";
import { route } from "./router";

// Access rules (Incursion Pro; src/pro.ts)

const ACCESS = "/api/workspaces/:slug/access-policy";

route("GET", ACCESS, async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.PRO) throw new HttpError(404, "not_found");
  return json({ ...unwrap(await env.PRO.policy(workspace.id)), your_ip: clientIp(request) });
});

route("PUT", ACCESS, async (request, env, params) => {
  const { user, session, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.PRO) throw new HttpError(404, "not_found");
  const { ip_ranges, require_two_factor } = await readJson<Record<string, unknown>>(request);
  if (!Array.isArray(ip_ranges)) throw new HttpError(400, "invalid_range");
  const twoFactor = session?.method === "sso" || (await authStub(env).twoFactorStatus(user.id)).on;
  const saved = unwrap(
    await env.PRO.setPolicy(
      workspace.id,
      { ip_ranges: ip_ranges.map(String), require_two_factor: require_two_factor === true },
      { ip: clientIp(request), twoFactor }
    )
  );
  await authStub(env).setAccessRules(workspace.id, saved.ip_ranges.length > 0 || saved.require_two_factor);
  await stub.recordSecurityEvent(
    user.id,
    "Changed access rules",
    `addresses: ${saved.ip_ranges.join(", ") || "any"}; two-factor ${saved.require_two_factor ? "required" : "optional"}`
  );
  return json({ ...saved, your_ip: clientIp(request) });
});

/** What this workspace's plan includes, so the app shows only that. */
route("GET", "/api/workspaces/:slug/plan", async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  if ((await stub.roleFor(user.id)) === null) throw new HttpError(403, "member_required");
  const features = env.PRO ? await env.PRO.features(workspace.id) : [];
  await stub.setProFeatures(features);
  return json({ available: Boolean(env.PRO), features, billing: (await env.PRO?.billing(workspace.id)) ?? null });
});

/** Where an admin buys a plan by card, or manages the one they bought: a page of the payment provider. */
route("POST", "/api/workspaces/:slug/plan/billing", async (request, env, params) => {
  const { workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.PRO) throw new HttpError(404, "not_found");
  const { plan } = await readJson<{ plan?: unknown }>(request);
  const back = `${new URL(env.APP_ORIGIN).origin}/${workspace.slug}/settings/plan/`;
  return json({ url: unwrap(await env.PRO.billingPage(workspace.id, String(plan), back, await stub.paidPeople())) });
});

/** The payment provider's webhook, handed to the Pro service unread: it checks the signature. */
route("POST", "/api/billing/webhook", async (request, env) => {
  if (!env.PRO) throw new HttpError(404, "not_found");
  if (Number(request.headers.get("content-length") ?? 0) > 262_144) throw new HttpError(413, "too_large");
  unwrap(await env.PRO.billingEvent(await request.text(), request.headers.get("stripe-signature") ?? ""));
  return new Response(null, { status: 204 });
});

/** Roles that hold in every project of the workspace. */
route("GET", "/api/workspaces/:slug/roles", async (request, env, params) => {
  const { user, stub } = await requireProAdmin(request, env, params.slug!, "workspace_roles");
  return json({ roles: unwrap(await stub.proRoles(user.id)) });
});

route("PUT", "/api/workspaces/:slug/roles", async (request, env, params) => {
  const { user, stub } = await requireProAdmin(request, env, params.slug!, "workspace_roles");
  const { roles } = await readJson<{ roles?: unknown }>(request);
  return json({ roles: unwrap(await stub.setProRoles(user.id, roles)) });
});

/** Approval steps: who may move work into a state. */
const APPROVALS = "/api/workspaces/:slug/projects/:projectId/approvals";

route("GET", APPROVALS, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const steps = unwrap(await stub.projectApprovals(user.id, params.projectId!));
  await requirePro(env, workspace.id, "approvals");
  return json({ approvals: steps });
});

route("PUT", `${APPROVALS}/:stateId`, async (request, env, params) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  const { approvers } = await readJson<{ approvers?: unknown }>(request);
  unwrap(await stub.projectApprovals(user.id, params.projectId!));
  if (!Array.isArray(approvers) || approvers.length) await requirePro(env, workspace.id, "approvals");
  return json({ approvals: unwrap(await stub.setApproval(user.id, params.projectId!, params.stateId!, approvers)) });
});

/** Copies this workspace's access rules to every other workspace the caller is an admin of. */
route("POST", `${ACCESS}/copy`, async (request, env, params) => {
  const { user, session, workspace } = await requireProAdmin(request, env, params.slug!, "central_rules");
  const policy = unwrap(await env.PRO!.policy(workspace.id));
  const twoFactor = session?.method === "sso" || (await authStub(env).twoFactorStatus(user.id)).on;
  const results = await Promise.all(
    (await authStub(env).listWorkspaces(user.id))
      .filter((other) => other.id !== workspace.id)
      .map(async (other) => {
        const stub = workspaceStub(env, other.id);
        if ((await stub.roleFor(user.id)) !== 20) return null;
        // Its own rules must let the caller in before they may change them.
        const allowedIn = await checkAccess(env, request, { user, session }, other.slug).then(
          () => true,
          () => false
        );
        const saved = allowedIn
          ? await env.PRO!.setPolicy(other.id, policy, { ip: clientIp(request), twoFactor })
          : fail(403, "access_refused");
        if (saved.ok) {
          await authStub(env).setAccessRules(other.id, policy.ip_ranges.length > 0 || policy.require_two_factor);
          await stub.recordSecurityEvent(user.id, "Copied access rules from another workspace", workspace.name);
        }
        return { name: other.name, error: saved.ok ? null : saved.code };
      })
  );
  return json({ workspaces: results.filter((one) => one !== null) });
});

route("GET", "/api/users/me/joinable-workspaces", async (request, env) => {
  const { user, session } = await authenticate(request, env);
  return json({ workspaces: await authStub(env).joinableWorkspaces(user.id), emailProved: provedEmail(session) });
});

route("POST", "/api/workspaces/:slug/join", async (request, env, params) => {
  const { user, session } = await authenticateSession(request, env);
  if (!provedEmail(session)) throw new HttpError(403, "email_not_proved");
  const { workspace, stub } = await resolveWorkspace(env, params.slug!);
  if (!(await authStub(env).canJoinByDomain(user.id, workspace.id))) throw new HttpError(403, "domain_not_approved");
  unwrap(
    await stub.joinByDomain({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    })
  );
  return json({ joined: true, slug: workspace.slug }, { status: 201 });
});
