// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it, vi } from "vitest";
import { beginIssueFetch } from "./begin-fetch";
import type { TLoader } from "@incursion/types";
import type { TFetchTarget } from "./begin-fetch";

const fakeStore = () => {
  const store = {
    controller: new AbortController(),
    setLoader: vi.fn<(loaderValue: TLoader) => void>(),
    clear: vi.fn<(shouldClearPaginationOptions?: boolean) => void>(),
  };
  return store satisfies TFetchTarget;
};

describe("starting a work item list fetch", () => {
  it("keeps the lists on screen for a background refresh, and cancels the previous request", () => {
    const store = fakeStore();
    const previous = store.controller;
    beginIssueFetch(store, "mutation", false);
    expect(store.clear).not.toHaveBeenCalled();
    expect(store.setLoader).not.toHaveBeenCalled();
    expect(previous.signal.aborted).toBe(true);
    expect(store.controller).not.toBe(previous);
    expect(store.controller.signal.aborted).toBe(false);
  });

  it("clears and shows the loader when a view opens", () => {
    const store = fakeStore();
    beginIssueFetch(store, "init-loader", true);
    expect(store.setLoader).toHaveBeenCalledWith("init-loader");
    expect(store.clear).toHaveBeenCalledWith(true);
  });
});
