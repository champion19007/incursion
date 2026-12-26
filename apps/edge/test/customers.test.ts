// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- one request at a time, so a failure names its case */

// Who may ask the customers service, and for which work items. The service itself (Incursion Pro) has its
// own tests; here a small one in memory stands in for it.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TCustomersService } from "../src/customers";
import type { Env } from "../src/env";
import worker from "../src/index";
import { ORIGIN, type TTestUser } from "./helpers";
import { expectCommitted, setupProject } from "./sync-helpers";

const done = { ok: true, value: null } as const;
const service = {
  setLicense: vi.fn<TCustomersService["setLicense"]>(),
  list: vi.fn<TCustomersService["list"]>(),
  save: vi.fn<TCustomersService["save"]>(),
  remove: vi.fn<TCustomersService["remove"]>(),
  link: vi.fn<TCustomersService["link"]>(),
  unlink: vi.fn<TCustomersService["unlink"]>(),
  forget: vi.fn<TCustomersService["forget"]>(),
};
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

const ask = async (user: TTestUser, path: string, method = "GET", body?: unknown, bindings: Partial<Env> = {}) => {
  const response = await worker.fetch!(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { authorization: `Bearer ${user.token}`, origin: ORIGIN, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }) as Parameters<NonNullable<typeof worker.fetch>>[0],
    { ...env, CUSTOMERS: service, ...bindings } as Env,
    ctx
  );
  return { status: response.status, body: response.status === 204 ? null : await response.json<any>() };
};

beforeEach(() => {
  service.setLicense.mockResolvedValue(done);
  service.list.mockResolvedValue({ ok: true, value: { customers: [], requests: [] } });
  service.save.mockResolvedValue({ ok: true, value: { id: "acme" } });
  service.remove.mockResolvedValue(done);
  service.link.mockResolvedValue(done);
  service.unlink.mockResolvedValue(done);
  service.forget.mockResolvedValue();
});
afterEach(() => vi.resetAllMocks());

const setup = async () => {
  const p = await setupProject();
  const { itemId, result } = await p.createItem(p.member, { name: "Export to CSV" });
  expectCommitted(result);
  return { ...p, itemId, base: `/api/workspaces/${p.workspace.slug}/customers` };
};

describe("customer requests", () => {
  it("shows requests only for the work items the reader can see", async () => {
    const p = await setup();
    const customers = [{ id: "acme", name: "Acme", domain: null }];
    const requests = [
      { customer_id: "acme", work_item_id: p.itemId, note: "Call" },
      { customer_id: "acme", work_item_id: crypto.randomUUID(), note: "A deleted item" },
    ];
    service.list.mockResolvedValue({ ok: true, value: { customers, requests } });
    expect((await ask(p.member2, p.base)).body).toEqual({
      customers,
      requests: [requests[0]],
      items: [expect.objectContaining({ id: p.itemId, name: "Export to CSV", identifier: "ALP" })],
    });
    expect((await ask(p.outsider, p.base)).body).toEqual({ customers, requests: [], items: [] });
    expect(service.list).toHaveBeenLastCalledWith(p.workspace.id, null);
    expect((await ask(p.member, `${p.base}?item=${p.itemId}`)).status).toBe(200);
    expect(service.list).toHaveBeenLastCalledWith(p.workspace.id, p.itemId);
  });

  it("lets members record requests only on work items they can see, and guests nothing", async () => {
    const p = await setup();
    const link = `${p.base}/acme/items/${p.itemId}`;
    expect((await ask(p.member2, link, "PUT", { note: " Asked twice " })).status).toBe(204);
    expect(service.link).toHaveBeenCalledWith(p.workspace.id, p.member2.id, "acme", p.itemId, "Asked twice");
    expect((await ask(p.member2, link, "DELETE")).status).toBe(204);
    service.link.mockClear();
    service.unlink.mockClear();
    service.list.mockClear();
    for (const [method, body] of [["PUT", {}], ["DELETE"]] as const)
      expect((await ask(p.outsider, link, method, body)).status).toBe(404);
    expect((await ask(p.outsider, `${p.base}?item=${p.itemId}`)).status).toBe(404);
    for (const [path, method, body] of [
      [p.base, "GET"],
      [p.base, "POST", { name: "Acme" }],
      [`${p.base}/acme`, "PATCH", { name: "Acme" }],
      [`${p.base}/acme`, "DELETE"],
      [`${p.base}/license`, "PUT", { key: "k" }],
      [link, "PUT", {}],
      [link, "DELETE"],
    ] as const)
      expect((await ask(p.guest, path, method, body)).status, `${method} ${path}`).toBe(403);
    for (const method of [service.list, service.link, service.unlink, service.save, service.remove, service.setLicense])
      expect(method).not.toHaveBeenCalled();
  });

  it("checks names and domains, and leaves deleting and the license to admins", async () => {
    const p = await setup();
    expect((await ask(p.member, p.base, "POST", { name: " Acme ", domain: "@ACME.com" })).status).toBe(201);
    expect(service.save).toHaveBeenLastCalledWith(p.workspace.id, p.member.id, null, {
      name: "Acme",
      domain: "acme.com",
    });
    expect((await ask(p.member, `${p.base}/acme`, "PATCH", { name: "Acme Ltd", domain: "" })).status).toBe(200);
    expect(service.save).toHaveBeenLastCalledWith(p.workspace.id, p.member.id, "acme", {
      name: "Acme Ltd",
      domain: null,
    });
    for (const [body, error] of [
      [{ name: " " }, "name_required"],
      [{ name: "A", domain: "acme" }, "invalid_domain"],
      [{ name: "A", domain: "gmail.com" }, "public_email_domain"],
    ] as const)
      expect(await ask(p.member, p.base, "POST", body)).toMatchObject({ status: 400, body: { error } });

    expect((await ask(p.member, `${p.base}/acme`, "DELETE")).status).toBe(403);
    expect((await ask(p.member, `${p.base}/license`, "PUT", { key: "k" })).status).toBe(403);
    expect((await ask(p.admin, `${p.base}/acme`, "DELETE")).status).toBe(204);
    expect((await ask(p.admin, `${p.base}/license`, "PUT", { key: "k" })).status).toBe(204);
    expect(service.setLicense).toHaveBeenCalledExactlyOnceWith(p.workspace.id, "k");
  });

  it("passes on the service's refusals, and has no customers without the service", async () => {
    const p = await setup();
    service.list.mockResolvedValue({ ok: false, status: 402, code: "license_required" });
    expect(await ask(p.member, p.base)).toMatchObject({ status: 402, body: { error: "license_required" } });
    const config = "/api/auth/config";
    expect((await ask(p.member, config)).body.customersEnabled).toBe(true);
    const without = { CUSTOMERS: undefined };
    expect((await ask(p.member, config, "GET", undefined, without)).body.customersEnabled).toBe(false);
    expect((await ask(p.member, p.base, "GET", undefined, without)).status).toBe(404);
    expect((await ask(p.admin, `${p.base}/acme`, "DELETE", undefined, without)).status).toBe(404);
  });

  it("forgets the customers of a deleted workspace", async () => {
    const p = await setup();
    const path = `/api/workspaces/${p.workspace.slug}`;
    expect((await ask(p.member, path, "DELETE")).status).toBe(403);
    expect(service.forget).not.toHaveBeenCalled();
    expect((await ask(p.admin, path, "DELETE")).status).toBe(204);
    expect(service.forget).toHaveBeenCalledExactlyOnceWith(p.workspace.id);
  });
});
