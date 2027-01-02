/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import Link from "next/link";
import { cn } from "@incursion/utils";

type Props = { label: string; tabs: { href: string; label: string; isActive: boolean }[] };

/** The tabs of a page, each with its own address. */
export function TabLinks({ label, tabs }: Props) {
  return (
    <nav aria-label={label} data-swipe-tabs={label} className="flex shrink-0 gap-1 overflow-x-auto py-2">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.isActive ? "page" : undefined}
          className={cn(
            "flex h-7 items-center rounded-md px-2.5 text-13 font-medium whitespace-nowrap transition-colors max-md:h-10",
            tab.isActive ? "bg-layer-1 text-primary" : "text-tertiary hover:text-primary"
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
