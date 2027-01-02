// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useSyncExternalStore } from "react";

// Same width as Tailwind's max-md, so this and the classes always agree.
let query: MediaQueryList | undefined;
const phoneQuery = () => (query ??= window.matchMedia("(max-width: 767px)"));

const subscribe = (onChange: () => void) => {
  phoneQuery().addEventListener("change", onChange);
  return () => phoneQuery().removeEventListener("change", onChange);
};

/** The same, outside of components. */
export const isPhone = () => phoneQuery().matches;

/** Phone width. Only for layouts that differ in markup; use max-md: classes for anything CSS can do. */
export const useIsPhone = () =>
  useSyncExternalStore(
    subscribe,
    () => phoneQuery().matches,
    () => false
  );
