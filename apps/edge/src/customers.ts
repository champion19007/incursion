// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Customer requests: which customers asked for a work item. The data and the license are kept by a
// separate service (Incursion Pro), called through the CUSTOMERS service binding; without the binding
// the app has no Customers page or row. This server decides who may ask, and for which work items.

import { DOMAIN, PUBLIC_EMAIL_DOMAINS } from "./auth/domains";
import { HttpError } from "./http";
import type { TResult } from "./sql";

type TCustomer = { id: string; name: string; domain: string | null };
type TRequest = { customer_id: string; work_item_id: string; note: string };

/** The methods of the service. Every one but setLicense and forget answers 402 without a license. */
export type TCustomersService = {
  setLicense(workspaceId: string, key: string): Promise<TResult<null>>;
  list(
    workspaceId: string,
    workItemId: string | null
  ): Promise<TResult<{ customers: TCustomer[]; requests: TRequest[] }>>;
  save(
    workspaceId: string,
    actorId: string,
    id: string | null,
    customer: { name: string; domain: string | null }
  ): Promise<TResult<{ id: string }>>;
  remove(workspaceId: string, id: string): Promise<TResult<null>>;
  link(
    workspaceId: string,
    actorId: string,
    customerId: string,
    workItemId: string,
    note: string
  ): Promise<TResult<null>>;
  unlink(workspaceId: string, customerId: string, workItemId: string): Promise<TResult<null>>;
  forget(workspaceId: string): Promise<void>;
};

/** A customer as typed: a name, and optionally the domain of its email addresses. */
export const customerInput = (input: Record<string, unknown>) => {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 120) : "";
  if (!name) throw new HttpError(400, "name_required");
  const domain = typeof input.domain === "string" ? input.domain.trim().toLowerCase().replace(/^@/, "") : "";
  if (domain && !DOMAIN.test(domain)) throw new HttpError(400, "invalid_domain");
  if (PUBLIC_EMAIL_DOMAINS.has(domain)) throw new HttpError(400, "public_email_domain");
  return { name, domain: domain || null };
};
