/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { Filter } from "lucide-react";
import { Button } from "@incursion/propel/button";
// components
import { ViewListLoader } from "@/components/ui/loader/view-list-loader";
// hooks
import { useGlobalView } from "@/hooks/store/use-global-view";
// local imports
import { GlobalViewListItem } from "./view-list-item";

type Props = {
  searchQuery: string;
  /** Opens the new-view form, from the empty state. */
  onCreate?: () => void;
};

export const GlobalViewsList = observer(function GlobalViewsList(props: Props) {
  const { searchQuery, onCreate } = props;
  // router
  const { workspaceSlug } = useParams();
  // store hooks
  const { fetchAllGlobalViews, currentWorkspaceViews, getSearchedViews } = useGlobalView();

  useSWR(
    workspaceSlug ? `GLOBAL_VIEWS_LIST_${workspaceSlug.toString()}` : null,
    workspaceSlug ? () => fetchAllGlobalViews(workspaceSlug.toString()) : null
  );

  if (!currentWorkspaceViews) return <ViewListLoader />;

  const filteredViewsList = getSearchedViews(searchQuery) ?? [];

  if (filteredViewsList.length === 0)
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-subtle px-6 py-10 text-center">
        <span className="grid size-10 place-items-center rounded-lg bg-layer-2 text-secondary">
          <Filter className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-14 font-bold text-primary">
            {searchQuery ? "No saved views match your search" : "No saved views yet"}
          </p>
          <p className="max-w-md text-13 text-secondary">
            Save a set of filters you use often, such as "Bugs due this week", to get back to it in one click.
          </p>
        </div>
        {!searchQuery && onCreate && (
          <Button variant="primary" size="lg" onClick={onCreate}>
            New view
          </Button>
        )}
      </div>
    );

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {filteredViewsList.map((viewId) => (
        <GlobalViewListItem key={viewId} viewId={viewId} />
      ))}
    </div>
  );
});
