/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactElement } from "react";
import { createContext } from "react";
import { isEdgeBackend } from "@/edge/config";
import { startEdgeLiveRefresh } from "@/edge/live-refresh";
import { loadPreferences } from "@/edge/preferences";
// plane web store
import { RootStore } from "@/store/root.store";

export let rootStore = new RootStore();

export const StoreContext = createContext<RootStore>(rootStore);

const initializeStore = () => {
  const newRootStore = rootStore ?? new RootStore();
  if (typeof window === "undefined") return newRootStore;
  if (!rootStore) rootStore = newRootStore;
  return newRootStore;
};

export const store = initializeStore();

// On the edge backend, other people's changes arrive over the sync connection.
if (isEdgeBackend && typeof window !== "undefined") startEdgeLiveRefresh(store);
// Settings > Preferences: size, motion and cursors before the first paint, the server copy after.
if (typeof window !== "undefined") void loadPreferences();

export function StoreProvider({ children }: { children: ReactElement }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
