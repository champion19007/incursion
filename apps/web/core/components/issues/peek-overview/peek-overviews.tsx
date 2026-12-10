/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { lazy, Suspense } from "react";
import { observer } from "mobx-react";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";

// The peek carries the editor; load it the first time a work item is opened from the home page.
const IssuePeekOverview = lazy(() =>
  import("@/components/issues/peek-overview").then((m) => ({ default: m.IssuePeekOverview }))
);

export const HomePeekOverviewsRoot = observer(function HomePeekOverviewsRoot() {
  const { peekIssue } = useIssueDetail();

  return peekIssue ? (
    <Suspense fallback={null}>
      <IssuePeekOverview />
    </Suspense>
  ) : null;
});
