/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TSyncStatus } from "@incursion/edge-sync";

const copy = vi.hoisted(() => ({
  ready: vi.fn<() => Promise<void>>(),
  status: vi.fn<() => Promise<TSyncStatus>>(),
  subscribe: vi.fn(),
}));
const worker = vi.hoisted(() => ({ workerCopy: vi.fn(), startWorker: vi.fn() }));
vi.mock("./worker-copy", () => ({ ...worker, wipeWorkerCopies: vi.fn(), closeWorkerCopy: vi.fn() }));

import { edgeContext, openEarly } from "./index";

/** Opens the workspace and records how that ended, if it has. */
const open = () => {
  const result: { value?: unknown; error?: unknown } = {};
  edgeContext.copy("acme").then(
    (value) => (result.value = value),
    (error: unknown) => (result.error = error)
  );
  return result;
};

describe("the first load of a workspace", () => {
  let arrive: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => Response.json({ user: { id: "user-1" } }));
    copy.ready.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    worker.workerCopy.mockReset().mockReturnValue(copy);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(["connecting", "catching_up"] as const)("keeps waiting for as long as it is %s", async (status) => {
    copy.status.mockResolvedValue(status);
    const result = open();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(result).toEqual({});
    arrive();
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toEqual({ value: copy });
  });

  it("fails with 503 once it is cut off from the server", async () => {
    copy.status.mockResolvedValue("offline");
    const result = open();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(result.error).toMatchObject({ status: 503, data: { error: "sync_unavailable" } });
  });
});

describe("opening the workspace in the address early", () => {
  const visit = async (pathname: string, signedIn = true) => {
    edgeContext.api.invalidate();
    worker.workerCopy.mockReset().mockReturnValue(copy);
    copy.ready.mockResolvedValue();
    copy.status.mockResolvedValue("live");
    vi.stubGlobal("window", { location: { pathname } });
    vi.stubGlobal("fetch", async (path: string) =>
      signedIn
        ? Response.json(path === "/api/workspaces" ? { workspaces: [{ slug: "acme" }] } : { user: { id: "user-1" } })
        : Response.json({ error: "unauthorized" }, { status: 401 })
    );
    await openEarly();
  };
  afterEach(() => vi.unstubAllGlobals());

  it("opens a workspace the person belongs to", async () => {
    await visit("/acme/projects/");
    expect(worker.workerCopy).toHaveBeenCalledWith("acme", "user-1");
  });

  it.each([
    ["another workspace", "/other/projects/", true],
    ["a page that is not a workspace", "/", true],
    ["someone signed out", "/acme/", false],
  ])("opens nothing for %s", async (_name, pathname, signedIn) => {
    await visit(pathname, signedIn);
    expect(worker.workerCopy).not.toHaveBeenCalled();
  });
});
