/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { cn } from "@incursion/ui";

type Props = {
  className?: string;
  control?: React.ReactNode;
  description?: React.ReactNode;
  title?: React.ReactNode;
  /** The page's own title, or a smaller one for a part of the page. */
  variant?: "page" | "section";
};

export function SettingsHeading({ className, control, description, title, variant = "page" }: Props) {
  const isPage = variant === "page";
  return (
    <div
      className={cn("flex flex-col items-start justify-between gap-4 md:flex-row md:items-center md:gap-8", className)}
    >
      <div className={cn("flex min-w-0 flex-col items-start", isPage ? "gap-2" : "gap-1")}>
        {/* Phones name the page in SettingsMobileNav. */}
        {title && isPage && <h1 className="text-24 font-semibold text-primary max-md:hidden">{title}</h1>}
        {title && !isPage && <h2 className="text-16 font-semibold text-primary">{title}</h2>}
        {description && (
          <p
            className={cn("max-w-2xl text-pretty text-secondary", isPage ? "text-14 leading-5.5" : "text-13 leading-5")}
          >
            {description}
          </p>
        )}
      </div>
      {control && <div className="shrink-0">{control}</div>}
    </div>
  );
}
