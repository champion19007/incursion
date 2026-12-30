// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { authStub } from "../auth/stub";
import { HttpError, json, readJson } from "../http";
import { domainRecord, hasDomainRecord } from "../pro";
import { provedEmail, requireWorkspaceAdmin, unwrap } from "./caller";
import { route } from "./router";

// Approved domains

route("GET", "/api/workspaces/:slug/domains", async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  return json({ domains: await authStub(env).workspaceDomains(workspace.id) });
});

route("PUT", "/api/workspaces/:slug/domains", async (request, env, params) => {
  const { user, session, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const { domains } = await readJson<{ domains?: unknown }>(request);
  const saved = unwrap(
    await authStub(env).setWorkspaceDomains(workspace.id, domains, provedEmail(session) ? user.email : null)
  );
  await stub.recordSecurityEvent(user.id, "Changed approved email domains", saved.join(", ") || "none");
  return json({ domains: saved });
});

/** The approved domains with the DNS record that proves each, for single sign-on and SCIM. */
const PROOFS = "/api/workspaces/:slug/domains/proofs";

route("GET", PROOFS, async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  const [domains, proved] = await Promise.all([
    authStub(env).workspaceDomains(workspace.id),
    authStub(env).provedDomains(workspace.id),
  ]);
  return json({
    domains: domains.map((domain) => ({
      domain,
      proved: proved.includes(domain),
      record: domainRecord(workspace.id, domain),
    })),
  });
});

route("POST", `${PROOFS}/:domain`, async (request, env, params) => {
  const { user, workspace, stub } = await requireWorkspaceAdmin(request, env, params.slug!);
  const domain = params.domain!.toLowerCase();
  if (!(await authStub(env).workspaceDomains(workspace.id)).includes(domain))
    throw new HttpError(400, "approved_domain_required");
  if (!(await hasDomainRecord(workspace.id, domain))) throw new HttpError(409, "record_not_found");
  unwrap(await authStub(env).proveDomain(workspace.id, domain));
  await stub.recordSecurityEvent(user.id, "Proved an email domain", domain);
  return new Response(null, { status: 204 });
});
