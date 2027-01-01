/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (c) 2026-present Incursion contributors
 */

import { useLocalStorage } from "@incursion/hooks";

/**
 * The panel beside a cycle's or module's work: whether it is open, kept in this browser.
 * Until someone chooses, it is open only where it fits next to the work.
 */
export const useDetailsPanel = (of: "cycle" | "module") => {
  // String(): modules used to store the words "true" and "false".
  const { storedValue, setValue } = useLocalStorage<boolean | null>(`${of}_sidebar_collapsed`, null);
  const isOpen = storedValue === null ? window.innerWidth >= 1024 : String(storedValue) === "false";
  return { isOpen, toggle: () => setValue(isOpen) };
};
