// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { customerInput } from "../customers";
import type { Env } from "../env";
import { HttpError, json, readJson } from "../http";
import { authenticate, requireWorkspaceAdmin, resolveWorkspace, unwrap } from "./caller";
import { route } from "./router";

// Customer requests (Incursion Pro; src/customers.ts)

const CUSTOMERS = "/api/workspaces/:slug/customers";

/** The service, for a member of the workspace who may see this work item, if one is named. */
const customersFor = async (request: Request, env: Env, slug: string, itemId?: string) => {
  const { user } = await authenticate(request, env);
  const { workspace, stub } = await resolveWorkspace(env, slug);
  const role = await stub.roleFor(user.id);
  if (role === null || role < 15) throw new HttpError(403, "member_required");
  if (!env.CUSTOMERS) throw new HttpError(404, "not_found");
  if (itemId !== undefined && !(await stub.visibleItems(user.id, [itemId])).length)
    throw new HttpError(404, "not_found");
  return { user, workspace, stub, customers: env.CUSTOMERS };
};

/** Customers and their requests: every work item the caller can see, or only ?item=. */
route("GET", CUSTOMERS, async (request, env, params, url) => {
  const itemId = url.searchParams.get("item");
  const { user, workspace, stub, customers } = await customersFor(request, env, params.slug!, itemId ?? undefined);
  const found = unwrap(await customers.list(workspace.id, itemId));
  const items = await stub.visibleItems(user.id, [...new Set(found.requests.map((row) => row.work_item_id))]);
  const visible = new Set(items.map((item) => item.id));
  return json({
    customers: found.customers,
    requests: found.requests.filter((row) => visible.has(row.work_item_id)),
    items,
  });
});

route("POST", CUSTOMERS, async (request, env, params) => {
  const { user, workspace, customers } = await customersFor(request, env, params.slug!);
  const input = customerInput(await readJson<Record<string, unknown>>(request));
  return json(unwrap(await customers.save(workspace.id, user.id, null, input)), { status: 201 });
});

route("PUT", `${CUSTOMERS}/license`, async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.CUSTOMERS) throw new HttpError(404, "not_found");
  const { key } = await readJson<{ key?: unknown }>(request);
  unwrap(await env.CUSTOMERS.setLicense(workspace.id, String(key ?? "")));
  return new Response(null, { status: 204 });
});

route("PATCH", `${CUSTOMERS}/:customerId`, async (request, env, params) => {
  const { user, workspace, customers } = await customersFor(request, env, params.slug!);
  const input = customerInput(await readJson<Record<string, unknown>>(request));
  return json(unwrap(await customers.save(workspace.id, user.id, params.customerId!, input)));
});

route("DELETE", `${CUSTOMERS}/:customerId`, async (request, env, params) => {
  const { workspace } = await requireWorkspaceAdmin(request, env, params.slug!);
  if (!env.CUSTOMERS) throw new HttpError(404, "not_found");
  unwrap(await env.CUSTOMERS.remove(workspace.id, params.customerId!));
  return new Response(null, { status: 204 });
});

/** Records that a customer asked for this work item, with an optional note. */
route("PUT", `${CUSTOMERS}/:customerId/items/:itemId`, async (request, env, params) => {
  const { user, workspace, customers } = await customersFor(request, env, params.slug!, params.itemId!);
  const { note } = await readJson<{ note?: unknown }>(request);
  const text = typeof note === "string" ? note.trim().slice(0, 500) : "";
  unwrap(await customers.link(workspace.id, user.id, params.customerId!, params.itemId!, text));
  return new Response(null, { status: 204 });
});

route("DELETE", `${CUSTOMERS}/:customerId/items/:itemId`, async (request, env, params) => {
  const { workspace, customers } = await customersFor(request, env, params.slug!, params.itemId!);
  unwrap(await customers.unlink(workspace.id, params.customerId!, params.itemId!));
  return new Response(null, { status: 204 });
});
