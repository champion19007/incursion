/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useContext } from "react";
// mobx store
import { StoreContext } from "@/lib/store-context";
// types
import type { ISectionStore } from "@/store/section.store";

/** Sections: the headings that group work items in a list. */
export const useSection = (): ISectionStore => {
  const context = useContext(StoreContext);
  if (context === undefined) throw new Error("useSection must be used within StoreProvider");
  return context.section;
};
