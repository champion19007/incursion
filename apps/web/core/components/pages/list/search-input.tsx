/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { ToolbarSearch } from "@/components/common/labelled-control";

type Props = {
  searchQuery: string;
  updateSearchQuery: (val: string) => void;
};

/** Always-open search for the pages list (it sits in the tab row, so it has no label). */
export function PageSearchInput({ searchQuery, updateSearchQuery }: Props) {
  return <ToolbarSearch value={searchQuery} onChange={updateSearchQuery} placeholder="Search pages..." />;
}
