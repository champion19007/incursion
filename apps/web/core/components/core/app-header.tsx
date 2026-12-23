/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { observer } from "mobx-react";
import { useParams, usePathname } from "next/navigation";
import { Row } from "@plane/ui";
import { cn } from "@plane/utils";
import { ExtendedAppHeader } from "@/components/common/extended-app-header";
import { PhoneBarButton, PhoneProjectTabs } from "@/components/navigation/phone-bar";
import { isProjectListPage } from "@/components/navigation/phone-tabs";
import { PageHelp } from "@/components/tutorials/page-help";
import { useProject } from "@/hooks/store/use-project";
import { useIsPhone } from "@/hooks/use-is-phone";

export interface AppHeaderProps {
  header: ReactNode;
  mobileHeader?: ReactNode;
  className?: string;
  rowClassName?: string;
}

export const AppHeader = observer(function AppHeader(props: AppHeaderProps) {
  const { header, mobileHeader, className, rowClassName } = props;
  const { projectId } = useParams();
  const pathname = usePathname() ?? "";
  const isPhone = useIsPhone();
  const { getPartialProjectById } = useProject();
  // On phones a project's lists are titled with the project; the tabs under it name the list.
  const tabsFor = isPhone && projectId && isProjectListPage(pathname) ? projectId.toString() : undefined;

  return (
    <div className={cn("z-[18]", className)}>
      {/* Page title row, Linear-style: a slim bar with a hairline under it; the current page reads as the
          title (styles/globals.css, .qq-page-header). */}
      <Row
        className={cn(
          "qq-page-header flex h-11 w-full items-center gap-2 border-b border-subtle bg-surface-1 px-4 max-md:h-13 max-md:gap-1 md:px-5",
          { "border-b-0 [&_[data-breadcrumbs]]:hidden": tabsFor },
          rowClassName
        )}
      >
        <PhoneBarButton />
        <div data-tour="page-header" className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          {tabsFor && (
            <h1 className="min-w-0 shrink truncate text-16 font-semibold text-primary">
              {getPartialProjectById(tabsFor)?.name}
            </h1>
          )}
          {/* Beside the project's name the page adds only its count and buttons. */}
          <div className={tabsFor ? "shrink-0" : "contents"}>
            <ExtendedAppHeader header={header} />
          </div>
        </div>
        {/* What this page is for, and its tour (components/tutorials). */}
        <div className="shrink-0">
          <PageHelp />
        </div>
      </Row>
      {tabsFor && <PhoneProjectTabs projectId={tabsFor} />}
      {/* eslint-disable-next-line oxc/const-comparisons */}
      {mobileHeader && mobileHeader}
    </div>
  );
});
