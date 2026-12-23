/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TSyncStatus } from "@plane/edge-sync";

const copy = vi.hoisted(() => ({
  ready: vi.fn<() => Promise<void>>(),
  status: vi.fn<() => Promise<TSyncStatus>>(),
  subscribe: vi.fn(),
}));
vi.mock("./worker-copy", () => ({ workerCopy: () => copy, wipeWorkerCopies: vi.fn(), closeWorkerCopy: vi.fn() }));

import { edgeContext } from "./index";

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
