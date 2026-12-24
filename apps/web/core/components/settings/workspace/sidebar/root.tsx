/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
// plane imports
import { cn } from "@plane/utils";
// helpers
import { getLastAppPath } from "@/helpers/last-app-path";
// local imports
import { WorkspaceSettingsSidebarItemCategories } from "./item-categories";

type Props = {
  className?: string;
};

/** The settings menu. In Settings it takes the place of the app's own menus, as in Linear. */
export function WorkspaceSettingsSidebarRoot(props: Props) {
  const { className } = props;
  const { workspaceSlug } = useParams();

  return (
    <div className={cn("flex h-full w-62 shrink-0 flex-col", className)}>
      <div className="px-3 pt-3 pb-2">
        <Link
          href={getLastAppPath(workspaceSlug?.toString() ?? "")}
          className="flex h-8 items-center gap-1.5 rounded-md px-1.5 text-13 font-medium text-secondary transition-colors hover:bg-layer-transparent-hover hover:text-primary max-md:h-10"
        >
          <ChevronLeft className="size-4 shrink-0" />
          Back to app
        </Link>
      </div>
      <WorkspaceSettingsSidebarItemCategories />
    </div>
  );
}
