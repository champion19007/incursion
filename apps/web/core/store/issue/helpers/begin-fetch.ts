// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { runInAction } from "mobx";
import type { TLoader } from "@incursion/types";

export type TFetchTarget = {
  controller: AbortController;
  setLoader: (loaderValue: TLoader) => void;
  clear: (shouldClearPaginationOptions?: boolean) => void;
};

/**
 * Starts a work item list fetch.
 *
 * A background refresh ("mutation": after an edit, a teammate's change or a reconnect) keeps the
 * current lists on screen: it only cancels the previous request, so an older answer can't land
 * last, and onfetchIssues then swaps the new lists in, in one step. Emptying the lists first made
 * every layout fall back to its loading skeleton on each edit (the board greyed out and redrew).
 *
 * Any other load (opening a view, changing layout) clears first and shows its loader.
 */
export const beginIssueFetch = (store: TFetchTarget, loadType: TLoader, shouldClearPaginationOptions: boolean) => {
  if (loadType === "mutation") {
    store.controller.abort();
    store.controller = new AbortController();
    return;
  }
  runInAction(() => {
    store.setLoader(loadType);
    store.clear(shouldClearPaginationOptions);
  });
};
