// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronRight, X } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { Button } from "@plane/propel/button";
import { CustomMenu, EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { generateWorkItemLink } from "@plane/utils";
import { LoadFailed } from "@/components/common/load-failed";
import { planningInput } from "@/components/planning/styles";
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

  if (!allowed)
    return <p className="p-5 text-13 text-secondary">Customers are not available to you in this workspace.</p>;
  if (error) return <LoadFailed />;
  if (data === undefined) return null;

  const change = async (path: string, method: string, body?: unknown) => {
    try {
      await customersApi(path, method, body);
      setEditing(null);
      await mutate();
    } catch (failure) {
      showCustomerError(failure);
    }
  };
  const remove = (customer: TCustomer) => {
    if (window.confirm(`Delete ${customer.name} and its requests? The work items stay. This cannot be undone.`))
      void change(`${base}/${customer.id}`, "DELETE");
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto">
      <header className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div>
          <h1 className="text-18 font-bold">Customers</h1>
          <p className="text-13 text-secondary">Who asked for which work items, so you can see what matters to whom.</p>
        </div>
        {data && data.customers.length > 0 && (
          <Button variant="primary" size="lg" onClick={() => setEditing({ name: "", domain: "" })}>
            Add customer
          </Button>
        )}
      </header>
      {data === null ? (
        <License
          workspaceSlug={workspaceSlug}
          isAdmin={isAdmin}
          save={(key) => change(`${base}/license`, "PUT", { key })}
        />
      ) : data.customers.length === 0 ? (
        <div className="mx-5 flex flex-col items-start gap-3 rounded-lg border border-subtle p-5">
          <div>
            <h2 className="text-14 font-semibold">No customers yet</h2>
            <p className="max-w-prose text-13 text-secondary">
              Add one here, or open a work item and choose Add customer. Each request then shows on both.
            </p>
          </div>
          <Button variant="primary" onClick={() => setEditing({ name: "", domain: "" })}>
            Add customer
          </Button>
        </div>
      ) : (
        <ul className="mx-5 mb-5 divide-y divide-subtle rounded-lg border border-subtle">
          {data.customers.map((customer) => (
            <li key={customer.id} className="flex items-start gap-2 p-2">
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

      <ModalCore
        isOpen={!!editing}
        handleClose={() => setEditing(null)}
        position={EModalPosition.TOP}
        width={EModalWidth.XL}
      >
        {editing && (
          <form
            className="relative flex flex-col gap-4 p-5"
            aria-label={editing.id ? "Edit customer" : "Add customer"}
            onSubmit={(event) => {
              event.preventDefault();
              const { id, name, domain } = editing;
              void change(id ? `${base}/${id}` : base, id ? "PATCH" : "POST", { name, domain });
            }}
          >
            <h3 className="text-[20px] font-bold text-primary">{editing.id ? "Edit customer" : "Add customer"}</h3>
            <label className="flex flex-col gap-1">
              <span className="text-14 font-bold text-primary">Name</span>
              <input
                required
                maxLength={120}
                value={editing.name}
                onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                className={planningInput}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-14 font-bold text-primary">Email domain (optional)</span>
              <input
                placeholder="acme.com"
                value={editing.domain}
                onChange={(event) => setEditing({ ...editing, domain: event.target.value })}
                className={planningInput}
              />
              <span className="text-12 text-tertiary">
                A work item emailed from this domain offers to add this customer&apos;s request.
              </span>
            </label>
            <Button variant="primary" size="xl" type="submit" className="w-full">
              Save
            </Button>
            {/* Last, so the dialog opens with the name focused. */}
            <button
              type="button"
              aria-label="Close"
              onClick={() => setEditing(null)}
              className="absolute top-4 right-4 grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-1-hover hover:text-primary"
            >
              <X className="size-4" />
            </button>
          </form>
        )}
      </ModalCore>
    </div>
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
    <div className="mx-5 flex max-w-xl flex-col gap-3 rounded-lg border border-subtle p-5">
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
              className={planningInput}
            />
            <Button type="submit" variant="primary">
              Save key
            </Button>
          </form>
        </>
      )}
    </div>
  );
});
