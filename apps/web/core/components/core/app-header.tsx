/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { observer } from "mobx-react";
import { Row } from "@plane/ui";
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
      {/* Page title row, Linear-style: a slim bar with a hairline under it; the current page reads as the
          title (styles/globals.css, .qq-page-header). */}
      <Row
        className={cn(
          "qq-page-header flex h-11 w-full items-center gap-2 border-b border-subtle bg-surface-1 px-4 md:px-5",
          rowClassName
        )}
      >
        <div data-tour="page-header" className="flex min-w-0 flex-1 items-center overflow-hidden">
          <ExtendedAppHeader header={header} />
        </div>
        {/* What this page is for, and its tour (components/tutorials). */}
        <div className="shrink-0">
          <PageHelp />
        </div>
      </Row>
      {/* eslint-disable-next-line oxc/const-comparisons */}
      {mobileHeader && mobileHeader}
    </div>
  );
});
