// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { useInstance } from "@/hooks/store/use-instance";
import { useUserPermissions } from "@/hooks/store/user";

export type TCustomer = { id: string; name: string; domain: string | null };
export type TCustomerData = {
  customers: TCustomer[];
  requests: { customer_id: string; work_item_id: string; note: string }[];
  /** The requested work items this person can see. */
  items: { id: string; name: string; project_id: string; identifier: string; sequence_id: number }[];
};

const ERRORS: Record<string, string> = {
  name_required: "Type a name.",
  name_taken: "There is already a customer with this name.",
  invalid_domain: "Type a domain such as acme.com.",
  public_email_domain: "Anyone can have an address there. Use the customer's own domain, or leave it empty.",
  domain_taken: "Another customer already has this domain.",
  invalid_license: "This key is not valid for this workspace, or it has expired.",
  customer_not_found: "This customer was deleted.",
};

/** The address of this workspace's customers on the server. */
export const customersPath = (workspaceSlug: string) =>
  `/api/workspaces/${encodeURIComponent(workspaceSlug)}/customers`;

/** The answer; null when the workspace has no Incursion Pro license. */
export const customersApi = async <T = TCustomerData>(path: string, method = "GET", body?: unknown) => {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (response.status === 402) return null;
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(ERRORS[data.error ?? ""] ?? "Check your connection and try again.");
  return data as T;
};

/** Says that a change to a customer was not saved, and why. */
export const showCustomerError = (error: unknown) =>
  setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: (error as Error).message });

/** Whether this server has customer requests and this person may use them: members, not guests. */
export const useCanUseCustomers = (workspaceSlug: string) => {
  const { config } = useInstance();
  const { allowPermissions } = useUserPermissions();
  return (
    !!config?.is_customers_enabled &&
    allowPermissions([EUserPermissions.ADMIN, EUserPermissions.MEMBER], EUserPermissionsLevel.WORKSPACE, workspaceSlug)
  );
};

/** The sender's domain of a work item made from an email: its description starts "From: Ann <ann@acme.com>". */
export const senderDomain = (descriptionHtml: string | undefined) =>
  /^From: .*@([a-z0-9.-]+)(?:&gt;)?$/i
    .exec(
      (descriptionHtml ?? "")
        .split("</p>")[0]!
        .replace(/<[^>]*>/g, "")
        .trim()
    )?.[1]
    ?.toLowerCase();
