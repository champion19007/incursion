// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The pieces of Shortcut-style hover cards, drawn inside <Tooltip variant="card">:
// a bold title with its icon, grey pills for values, and label/value rows.

import type { ReactNode } from "react";

export function HoverCardTitle({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2 text-16 leading-snug font-semibold text-white">
      {icon && <span className="flex shrink-0 items-center">{icon}</span>}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

export function HoverCardPill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex w-fit items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-13 font-medium text-white">
      {children}
    </span>
  );
}

/** Label rows: an icon and a muted label on the left, a pill on the right. */
export function HoverCardRows({ rows }: { rows: { icon: ReactNode; label: string; value: ReactNode }[] }) {
  return (
    <span className="mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1.5 border-t border-white/10 pt-2">
      {rows.map((row) => (
        <span key={row.label} className="contents">
          <span className="flex text-[#8b90a3]">{row.icon}</span>
          <span className="pr-6 text-13 text-[#a9adbd]">{row.label}</span>
          <span className="justify-self-end">
            <HoverCardPill>{row.value}</HoverCardPill>
          </span>
        </span>
      ))}
    </span>
  );
}
