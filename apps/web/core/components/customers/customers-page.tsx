// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronRight } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { CustomMenu } from "@incursion/ui";
import { generateWorkItemLink } from "@incursion/utils";
import {
  AgileDialog,
  AgileHeading,
  AgilePage,
  EmptyState,
  FormEnd,
  ListLoading,
  LoadFailed,
  agileField,
  agileHint,
  agileInput,
} from "@/components/agile/primitives";
import { askFirst } from "@/components/common/confirm";
import { ToolbarSearch } from "@/components/common/labelled-control";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import {
  customersApi,
  customersPath,
  showCustomerError,
  useCanUseCustomers,
  type TCustomer,
  type TCustomerData,
} from "./customers";

/** Workspace > Customers: who asked for what. Part of Incursion Pro (apps/edge/src/customers.ts). */
export const CustomersPage = observer(function CustomersPage({ workspaceSlug }: { workspaceSlug: string }) {
  const base = customersPath(workspaceSlug);
  const allowed = useCanUseCustomers(workspaceSlug);
  const { allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE, workspaceSlug);
  const { data, error, mutate } = useSWR(allowed ? ["customers", workspaceSlug] : null, () => customersApi(base));
  const [editing, setEditing] = useState<{ id?: string; name: string; domain: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  const heading = {
    title: "Customers",
    description: "Who asked for which work items, so you can see what matters to whom.",
  };
  if (!allowed || data === undefined)
    return (
      <AgilePage>
        <AgileHeading {...heading} />
        {!allowed ? (
          <EmptyState title="Customers are not available to you">
            They are part of Incursion Pro, for the members of a workspace that has it.
          </EmptyState>
        ) : error ? (
          <LoadFailed message="Customers could not be loaded." onRetry={() => void mutate()} />
        ) : (
          <ListLoading />
        )}
      </AgilePage>
    );

  const change = async (path: string, method: string, body?: unknown) => {
    setSaving(true);
    try {
      await customersApi(path, method, body);
      setEditing(null);
      await mutate();
    } catch (failure) {
      showCustomerError(failure);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (customer: TCustomer) => {
    const yes = await askFirst({
      title: "Delete customer",
      content: `${customer.name} and its requests go. The work items stay. This cannot be undone.`,
      action: "Delete",
    });
    if (yes) void change(`${base}/${customer.id}`, "DELETE");
  };

  const add = (
    <Button variant="primary" size="xl" onClick={() => setEditing({ name: "", domain: "" })}>
      Add customer
    </Button>
  );
  const words = search.trim().toLowerCase();
  const shown =
    data?.customers.filter(({ name, domain }) => `${name} ${domain ?? ""}`.toLowerCase().includes(words)) ?? [];

  return (
    <AgilePage>
      <AgileHeading {...heading}>{!!data?.customers.length && add}</AgileHeading>
      {data === null ? (
        <License
          workspaceSlug={workspaceSlug}
          isAdmin={isAdmin}
          save={(key) => change(`${base}/license`, "PUT", { key })}
        />
      ) : data.customers.length === 0 ? (
        <EmptyState title="No customers yet" action={add}>
          Add one here, or open a work item and choose Add customer. Each request then shows on both.
        </EmptyState>
      ) : (
        <>
          <div className="mb-3">
            <ToolbarSearch value={search} onChange={setSearch} placeholder="Find a customer" />
          </div>
          {shown.length === 0 ? (
            <EmptyState title="No customer matches">Try another name or domain.</EmptyState>
          ) : (
            <ul className="divide-y divide-subtle rounded-lg border border-subtle">
              {shown.map((customer) => (
                <li key={customer.id} className="flex items-start gap-2 p-1.5">
                  <Requests workspaceSlug={workspaceSlug} customer={customer} data={data} />
                  <CustomMenu
                    ellipsis
                    closeOnSelect
                    className="flex min-h-8 items-center max-md:min-h-11"
                    placement="bottom-end"
                    ariaLabel={`${customer.name} actions`}
                  >
                    <CustomMenu.MenuItem onClick={() => setEditing({ ...customer, domain: customer.domain ?? "" })}>
                      Edit
                    </CustomMenu.MenuItem>
                    {isAdmin && <CustomMenu.MenuItem onClick={() => remove(customer)}>Delete</CustomMenu.MenuItem>}
                  </CustomMenu>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {editing && (
        <AgileDialog title={editing.id ? "Edit customer" : "Add customer"} onClose={() => setEditing(null)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const { id, name, domain } = editing;
              void change(id ? `${base}/${id}` : base, id ? "PATCH" : "POST", { name, domain });
            }}
          >
            <label className={agileField}>
              Name
              <input
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
                autoFocus
                required
                maxLength={120}
                value={editing.name}
                onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                className={agileInput}
              />
            </label>
            <label className={agileField}>
              Email domain (optional)
              <input
                placeholder="acme.com"
                value={editing.domain}
                onChange={(event) => setEditing({ ...editing, domain: event.target.value })}
                className={agileInput}
              />
              <span className={agileHint}>
                A work item emailed from this domain offers to add this customer&apos;s request.
              </span>
            </label>
            <FormEnd
              error={null}
              saving={saving}
              disabled={!editing.name.trim()}
              label={editing.id ? "Save customer" : "Add customer"}
              onCancel={() => setEditing(null)}
            />
          </form>
        </AgileDialog>
      )}
    </AgilePage>
  );
});

/** One customer; opening it lists the work items it asked for. */
function Requests({
  workspaceSlug,
  customer,
  data,
}: {
  workspaceSlug: string;
  customer: TCustomer;
  data: TCustomerData;
}) {
  const requests = data.requests.filter((request) => request.customer_id === customer.id);
  const hidden = requests.filter((request) => !data.items.some(({ id }) => id === request.work_item_id)).length;
  return (
    <details className="group min-w-0 flex-1">
      <summary className="flex min-h-8 cursor-pointer list-none items-center gap-x-3 rounded-md px-2 text-13 hover:bg-layer-1-hover max-md:min-h-11">
        <ChevronRight className="size-4 shrink-0 text-tertiary transition-transform group-open:rotate-90" />
        <span className="min-w-0 truncate font-medium text-primary">{customer.name}</span>
        <span className="min-w-0 truncate text-tertiary max-md:hidden">{customer.domain}</span>
        <span className="ml-auto shrink-0 text-secondary">
          {requests.length === 1 ? "1 request" : `${requests.length} requests`}
        </span>
      </summary>
      <ul className="flex flex-col gap-1 py-1 pr-2 pl-9 text-13">
        {requests.length === 0 && (
          <li className="text-tertiary">No requests yet. Open a work item and choose Add customer.</li>
        )}
        {hidden > 0 && (
          <li className="order-last text-12 text-tertiary">
            {hidden === 1 ? "1 more is" : `${hidden} more are`} in projects you cannot open.
          </li>
        )}
        {requests.map((request) => {
          const item = data.items.find(({ id }) => id === request.work_item_id);
          if (!item) return null;
          return (
            <li key={item.id}>
              <Link
                href={generateWorkItemLink({
                  workspaceSlug,
                  projectId: item.project_id,
                  issueId: item.id,
                  projectIdentifier: item.identifier,
                  sequenceId: item.sequence_id,
                })}
                className="text-primary hover:underline"
              >
                <span className="whitespace-nowrap text-tertiary">
                  {item.identifier}-{item.sequence_id}
                </span>{" "}
                {item.name}
              </Link>
              {request.note && <p className="text-12 break-words text-tertiary">{request.note}</p>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** Shown until an admin adds the workspace's Incursion Pro license key. */
const License = observer(function License({
  workspaceSlug,
  isAdmin,
  save,
}: {
  workspaceSlug: string;
  isAdmin: boolean;
  save: (key: string) => Promise<void>;
}) {
  const { getWorkspaceBySlug } = useWorkspace();
  const [key, setKey] = useState("");
  return (
    <div className="flex max-w-xl flex-col gap-3 rounded-lg border border-subtle p-5">
      <div>
        <h2 className="text-14 font-semibold">Customers are part of Incursion Pro</h2>
        <p className="text-13 text-secondary">
          {isAdmin
            ? "Paste the license key for this workspace. A key works only for the workspace ID it was made for:"
            : "A workspace admin can turn them on with a license key."}
        </p>
      </div>
      {isAdmin && (
        <>
          <code className="text-12 break-all text-primary select-all">{getWorkspaceBySlug(workspaceSlug)?.id}</code>
          <form
            className="flex flex-col items-start gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void save(key);
            }}
          >
            <input
              required
              aria-label="License key"
              placeholder="License key"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              className={agileInput}
            />
            <Button type="submit" variant="primary" size="xl">
              Save key
            </Button>
          </form>
        </>
      )}
    </div>
  );
});
