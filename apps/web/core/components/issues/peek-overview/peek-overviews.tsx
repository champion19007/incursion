/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { lazy, Suspense, useEffect } from "react";
import { observer } from "mobx-react";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { loadIssueModalForm } from "../issue-modal/modal";

// The peek carries the editor, so it stays out of the pages' first load.
const loadPeek = () => import("@/components/issues/peek-overview");
const IssuePeekOverview = lazy(() => loadPeek().then((m) => ({ default: m.IssuePeekOverview })));

/** For work item lists: fetched once the list shows, so opening or editing an item is instant and works offline. */
export function ListPeekOverviewsRoot() {
  useEffect(() => {
    void Promise.allSettled([loadPeek(), loadIssueModalForm()]);
  }, []);
  return <HomePeekOverviewsRoot />;
}

/** Fetched the first time a work item is opened. */
export const HomePeekOverviewsRoot = observer(function HomePeekOverviewsRoot() {
  const { peekIssue } = useIssueDetail();

  return peekIssue ? (
    <Suspense fallback={null}>
      <IssuePeekOverview />
    </Suspense>
  ) : null;
});
