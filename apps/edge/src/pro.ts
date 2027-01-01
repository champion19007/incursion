// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Incursion Pro: what a workspace's license lets it use, and its access rules. A separate service keeps
// the licenses and rules, called through the PRO service binding; without the binding every Pro feature
// is off. This server decides who may change the rules, and applies them.

import { SessionCache } from "./auth/session-cache";
import { authStub } from "./auth/stub";
import type { Env } from "./env";
import { HttpError } from "./http";
import type { TResult } from "./sql";

export type TProFeature =
  | "sso"
  | "scim"
  | "audit_log"
  | "sla"
  | "ip_limits"
  | "required_two_factor"
  | "approvals"
  | "workspace_roles"
  | "central_rules";

export type TAccessPolicy = { ip_ranges: string[]; require_two_factor: boolean };
type TPerson = { ip: string; twoFactor: boolean };
/** The workspace's plan, and every plan with what it includes and whether it can be bought by card. */
type TBilling = {
  on: boolean;
  paying: boolean;
  plan: string | null;
  plans: { name: string; features: readonly string[]; sold: boolean }[];
};

export type TProService = {
  features(workspaceId: string): Promise<readonly string[]>;
  policy(workspaceId: string): Promise<TResult<TAccessPolicy>>;
  setPolicy(workspaceId: string, policy: TAccessPolicy, actor: TPerson): Promise<TResult<TAccessPolicy>>;
  billing(workspaceId: string): Promise<TBilling>;
  billingPage(workspaceId: string, plan: string, returnUrl: string, people: number): Promise<TResult<string>>;
  setPeople(workspaceId: string, people: number): Promise<void>;
  billingEvent(body: string, signature: string): Promise<TResult<null>>;
  refusal(workspaceId: string, person: TPerson): Promise<"ip_not_allowed" | "two_factor_setup_required" | null>;
};

/** Whether this workspace's plan includes a feature. Never, on a server without the Pro service. */
export const hasPro = async (env: Env, workspaceId: string, feature: TProFeature) =>
  env.PRO !== undefined && (await env.PRO.features(workspaceId)).includes(feature);

/** Refuses the request unless this workspace's plan includes the feature. */
export const requirePro = async (env: Env, workspaceId: string, feature: TProFeature) => {
  if (!env.PRO) throw new HttpError(404, "not_found");
  if (!(await hasPro(env, workspaceId, feature))) throw new HttpError(402, "license_required");
};

/** The DNS record that proves a workspace controls a domain. */
export const domainRecord = (workspaceId: string, domain: string) => ({
  name: `_incursion.${domain}`,
  value: `incursion-verify=${workspaceId}`,
});

/** Whether the domain has that record now, asked over HTTPS (a Worker has no DNS resolver of its own). */
export const hasDomainRecord = async (workspaceId: string, domain: string) => {
  const { name, value } = domainRecord(workspaceId, domain);
  const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, {
    headers: { accept: "application/dns-json" },
  });
  if (!response.ok) throw new HttpError(502, "dns_unreachable");
  const { Answer = [] } = (await response.json()) as { Answer?: { type: number; data: string }[] };
  return Answer.some((record) => record.type === 16 && record.data.replaceAll('"', "") === value);
};

const allowed = new SessionCache<true>(30_000, 10_000);

/**
 * Refuses someone the workspace's access rules shut out. Only workspaces that have rules ask the
 * service, and for those a failure to answer is a refusal. An allowed answer is kept for 30 seconds.
 */
export const checkAccess = async (
  env: Env,
  request: Request,
  caller: { user: { id: string }; session: { method: string } | null },
  slug: string
) => {
  if (!env.PRO) return;
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const bySso = caller.session?.method === "sso";
  const key = JSON.stringify([slug, caller.user.id, ip, bySso]);
  if (allowed.get(key)) return;
  const workspaceId = await authStub(env).workspaceWithRules(slug);
  if (workspaceId) {
    // The company's own login asks for its own second step.
    const twoFactor = bySso || (await authStub(env).twoFactorStatus(caller.user.id)).on;
    const refusal = await env.PRO.refusal(workspaceId, { ip, twoFactor });
    if (refusal) throw new HttpError(403, refusal);
  }
  allowed.set(key, true);
};
