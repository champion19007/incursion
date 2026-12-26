// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Building2, Plus, X } from "lucide-react";
import { Button } from "@plane/propel/button";
import { SidebarPropertyListItem } from "@/components/common/layout/sidebar/property-list-item";
import { planningInput } from "@/components/planning/styles";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import {
  customersApi,
  customersPath,
  senderDomain,
  showCustomerError,
  useCanUseCustomers,
  type TCustomer,
} from "./customers";

type Props = { workspaceSlug: string; issueId: string };

/** The work item's "Customers" row: who asked for it, with a note each. */
export const CustomersProperty = observer(function CustomersProperty({ workspaceSlug, issueId }: Props) {
  const {
    issue: { getIssueById },
  } = useIssueDetail();
  const allowed = useCanUseCustomers(workspaceSlug);
  const base = customersPath(workspaceSlug);
  const { data, mutate } = useSWR(allowed ? ["customers", workspaceSlug, issueId] : null, () =>
    customersApi(`${base}?item=${encodeURIComponent(issueId)}`)
  );
  const [draft, setDraft] = useState<{ name: string; note: string } | null>(null);
  const [saving, setSaving] = useState(false);
  if (!data) return null;

  const requests = data.requests.map((request) => ({
    ...request,
    name: data.customers.find((customer) => customer.id === request.customer_id)?.name,
  }));
  const others = data.customers.filter((customer) => !requests.some((request) => request.customer_id === customer.id));
  const domain = senderDomain(getIssueById(issueId)?.description_html);
  const sender = domain && others.find((customer) => customer.domain === domain);

  const change = async (action: () => Promise<unknown>) => {
    setSaving(true);
    try {
      await action();
      setDraft(null);
    } catch (error) {
      showCustomerError(error);
    }
    await mutate();
    setSaving(false);
  };
  const link = (customer: Pick<TCustomer, "id">, note: string) =>
    customersApi(`${base}/${customer.id}/items/${issueId}`, "PUT", { note });
  const add = ({ name, note }: { name: string; note: string }) =>
    change(async () => {
      const typed = name.trim().toLowerCase();
      const customer =
        data.customers.find((known) => known.name.toLowerCase() === typed) ??
        (await customersApi<{ id: string }>(base, "POST", { name }));
      if (customer) await link(customer, note);
    });

  return (
    <SidebarPropertyListItem
      icon={Building2}
      label="Customers"
      appendElement={requests.length > 0 && <span className="text-12 text-tertiary">{requests.length}</span>}
    >
      <div className="flex w-full min-w-0 flex-col gap-1 py-1 whitespace-normal">
        {requests.map((request) => (
          <div key={request.customer_id} className="flex min-w-0 items-start gap-1 px-1">
            <div className="min-w-0 flex-1">
              <p className="truncate text-primary">{request.name}</p>
              {request.note && <p className="text-12 break-words text-tertiary">{request.note}</p>}
            </div>
            <button
              type="button"
              aria-label={`Remove ${request.name}`}
              disabled={saving}
              onClick={() =>
                void change(() => customersApi(`${base}/${request.customer_id}/items/${issueId}`, "DELETE"))
              }
              className="grid size-6 shrink-0 place-items-center rounded-sm text-tertiary hover:bg-layer-2 hover:text-primary max-md:size-9"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {draft ? (
          <form
            aria-label="Add customer"
            className="flex flex-col gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void add(draft);
            }}
          >
            <input
              // oxlint-disable-next-line jsx_a11y/no-autofocus -- opened by "Add customer"; the name is the first thing to type
              autoFocus
              required
              list={`customers-${issueId}`}
              maxLength={120}
              aria-label="Customer"
              placeholder="Choose or type a new name"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              className={planningInput}
            />
            <datalist id={`customers-${issueId}`}>
              {others.map((customer) => (
                <option key={customer.id}>{customer.name}</option>
              ))}
            </datalist>
            <input
              maxLength={500}
              aria-label="Note"
              placeholder="Note (optional)"
              value={draft.note}
              onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              className={planningInput}
            />
            <div className="flex gap-1.5">
              <Button type="submit" variant="primary" disabled={saving}>
                Add
              </Button>
              <Button variant="secondary" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <>
            {sender && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void change(() => link(sender, ""))}
                className="flex min-h-6 items-center gap-1 rounded-sm px-1 text-left text-accent-primary hover:bg-layer-2 max-md:min-h-9"
              >
                <Plus className="size-3.5 shrink-0" />
                Add request from {sender.name}
              </button>
            )}
            <button
              type="button"
              onClick={() => setDraft({ name: "", note: "" })}
              className="flex min-h-6 items-center gap-1 rounded-sm px-1 text-left text-placeholder hover:bg-layer-2 max-md:min-h-9"
            >
              <Plus className="size-3.5 shrink-0" />
              Add customer
            </button>
          </>
        )}
      </div>
    </SidebarPropertyListItem>
  );
});
