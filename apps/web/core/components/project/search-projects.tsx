/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useTranslation } from "@incursion/i18n";
import { LabelledControl, ToolbarSearch } from "@/components/common/labelled-control";
import { useProjectFilter } from "@/hooks/store/use-project-filter";

/** The projects page's always-open search, in the labelled toolbar. */
export const ProjectSearch = observer(function ProjectSearch() {
  const { t } = useTranslation();
  const { searchQuery, updateSearchQuery } = useProjectFilter();
  return (
    <LabelledControl label="Filter" className="shrink-0">
      <ToolbarSearch value={searchQuery} onChange={updateSearchQuery} placeholder={`${t("common.search.label")}...`} />
    </LabelledControl>
  );
});
