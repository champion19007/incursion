/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { cn } from "@incursion/utils";

/** The number on the inbox icon: unread messages that came since the person last had the inbox open. */
export function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "min-w-4 rounded-full bg-accent-primary px-1 text-center text-10 leading-4 font-medium text-on-accent tabular-nums",
        className
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
