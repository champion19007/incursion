/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { useTranslation } from "@incursion/i18n";
import type { ISearchIssueResponse } from "@incursion/types";
// assets
// components
import { SimpleEmptyState } from "@/components/empty-state/simple-empty-state-root";

interface EmptyStateProps {
  issues: ISearchIssueResponse[];
  searchTerm: string;
  debouncedSearchTerm: string;
  isSearching: boolean;
}

function EmptyStateContainer({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col items-center justify-center px-3 py-8 text-center">{children}</div>;
}

export function IssueSearchModalEmptyState({ issues, searchTerm, debouncedSearchTerm, isSearching }: EmptyStateProps) {
  const { t } = useTranslation();

  if (issues.length === 0 && searchTerm !== "" && debouncedSearchTerm !== "" && !isSearching) {
    return (
      <EmptyStateContainer>
        <SimpleEmptyState title={t("issue_relation.empty_state.no_issues.title")} assetKey="work-item" />
      </EmptyStateContainer>
    );
  } else if (issues.length === 0) {
    return (
      <EmptyStateContainer>
        <SimpleEmptyState title={t("issue_relation.empty_state.search.title")} assetKey="search" />
      </EmptyStateContainer>
    );
  }
  return null;
}
