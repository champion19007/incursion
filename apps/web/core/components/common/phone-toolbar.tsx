// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { ReactNode } from "react";

/** One control in a PhoneToolbar. */
export const PHONE_CHIP =
  "flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-subtle bg-layer-1 px-3.5 text-13 font-medium whitespace-nowrap text-secondary";

/** The row of view controls under a page's title on phones. It scrolls sideways when they do not all fit. */
export function PhoneToolbar({ children }: { children: ReactNode }) {
  return (
    <div className="relative z-[13] flex shrink-0 items-center gap-2 overflow-x-auto border-b border-subtle bg-surface-1 px-4 py-2 md:hidden">
      {children}
    </div>
  );
}
