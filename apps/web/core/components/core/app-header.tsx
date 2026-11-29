/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { observer } from "mobx-react";
// plane imports
import { Row } from "@plane/ui";
// components
import { cn } from "@plane/utils";
import { ExtendedAppHeader } from "@/components/common/extended-app-header";
import { PageHelp } from "@/components/tutorials/page-help";

export interface AppHeaderProps {
  header: ReactNode;
  mobileHeader?: ReactNode;
  className?: string;
  rowClassName?: string;
}

export const AppHeader = observer(function AppHeader(props: AppHeaderProps) {
  const { header, mobileHeader, className, rowClassName } = props;

  return (
    <div className={cn("z-[18]", className)}>
      {/* Page title row: no rule under it; the current page reads as the title (styles/globals.css, .qq-page-header). */}
      <Row
        className={cn(
          "qq-page-header flex h-14 w-full items-center gap-2 bg-surface-1 px-4 pt-1 md:px-[26px]",
          rowClassName
        )}
      >
        <div data-tour="page-header" className="flex min-w-0 flex-1 items-center">
          <ExtendedAppHeader header={header} />
        </div>
        {/* What this page is for, and its tour (components/tutorials). */}
        <PageHelp />
      </Row>
      {/* eslint-disable-next-line oxc/const-comparisons */}
      {mobileHeader && mobileHeader}
    </div>
  );
});
