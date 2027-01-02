// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import useSWR from "swr";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";

export const PRO_FEATURES = {
  customers: "Customer requests",
  sso: "Single sign-on",
  scim: "User provisioning (SCIM)",
  audit_log: "Audit log",
  sla: "SLAs",
  ip_limits: "Limit access by IP address",
  required_two_factor: "Require two-factor sign-in",
  approvals: "Approval steps",
  workspace_roles: "Workspace roles",
  central_rules: "Shared rules across workspaces",
} as const;
export type TProFeature = keyof typeof PRO_FEATURES;

const ERRORS: Record<string, string> = {
  invalid_license: "That key is not valid for this workspace, or it has expired.",
  invalid_range: "Use addresses like 203.0.113.7 or ranges like 203.0.113.0/24, one per line.",
  too_many_ranges: "Use at most 50 addresses or ranges.",
  own_address_not_allowed: "Add your own address first, or you would lock yourself out.",
  own_two_factor_off: "Turn on two-factor sign-in for your own account first.",
  record_not_found: "The DNS record isn't there yet. New records can take a while to appear.",
  dns_unreachable: "The DNS lookup did not answer. Try again in a minute.",
  license_required: "Your workspace's plan does not include this.",
  unknown_plan: "That plan cannot be bought by card.",
  invalid_approvers: "Only members and admins of this project can approve.",
};

export class ApiError extends Error {
  constructor(readonly code: string) {
    super(ERRORS[code] ?? (code ? `The server refused it (${code}).` : "Check your connection and try again."));
  }
}

/** Calls /api/workspaces/<slug>/<part>; throws an ApiError with a message people can act on. */
export const workspaceApi = async <T>(slug: string, part: string, method = "GET", body?: unknown): Promise<T> => {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/${part}`, {
    method,
    credentials: "same-origin",
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(data.error ?? "");
  return data;
};

/** Runs a change, and says so when it is refused. Answers whether it went through. */
export const attempt = async (change: () => Promise<unknown>) => {
  try {
    await change();
    return true;
  } catch (error) {
    setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: (error as Error).message });
    return false;
  }
};

/** From the smallest plan to the largest. */
export const PLAN_NAMES = { pro: "Pro", business: "Business", enterprise: "Enterprise" } as const;
export type TPlanName = keyof typeof PLAN_NAMES;

type TBilling = {
  on: boolean;
  paying: boolean;
  plan: TPlanName | null;
  plans: { name: TPlanName; features: TProFeature[]; sold: boolean }[];
};
type TPlan = { available: boolean; features: TProFeature[]; billing: TBilling | null };

/** The smallest plan that includes a feature, or nothing when none does. */
export const planWith = (plan: TPlan | undefined, feature: TProFeature) => {
  const found = plan?.billing?.plans.find(({ features }) => features.includes(feature));
  return found && PLAN_NAMES[found.name];
};

/** What the workspace's plan includes. */
export const usePlan = (workspaceSlug: string | undefined) => {
  const { data, error, mutate } = useSWR<TPlan, ApiError>(
    workspaceSlug ? ["workspace-plan", workspaceSlug] : null,
    () => workspaceApi<TPlan>(workspaceSlug!, "plan"),
    { shouldRetryOnError: false }
  );
  return { plan: data, error, reload: mutate, has: (feature: TProFeature) => !!data?.features.includes(feature) };
};
