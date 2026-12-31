/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { EmptyStateCompact } from "@incursion/propel/empty-state";
import type { TChartData } from "@incursion/types";
// hooks
import { useAnalytics } from "@/hooks/store/use-analytics";
// services
import { AnalyticsService } from "@/services/analytics.service";
import AnalyticsSectionWrapper from "../analytics-section-wrapper";
import { ProjectInsightsLoader } from "../loaders";

const analyticsService = new AnalyticsService();

const ProjectInsights = observer(function ProjectInsights() {
  const params = useParams();
  const { t } = useTranslation();
  const workspaceSlug = params.workspaceSlug.toString();
  const { selectedDuration, selectedDurationLabel, selectedProjects, selectedCycle, selectedModule, isPeekView } =
    useAnalytics();

  const { data: projectInsightsData, isLoading: isLoadingProjectInsight } = useSWR(
    `radar-chart-project-insights-${workspaceSlug}-${selectedDuration}-${selectedProjects}-${selectedCycle}-${selectedModule}-${isPeekView}`,
    () =>
      analyticsService.getAdvanceAnalyticsCharts<TChartData<string, string>[]>(
        workspaceSlug,
        "projects",
        {
          // date_filter: selectedDuration,
          ...(selectedProjects?.length > 0 && { project_ids: selectedProjects?.join(",") }),
          ...(selectedCycle ? { cycle_id: selectedCycle } : {}),
          ...(selectedModule ? { module_id: selectedModule } : {}),
        },
        isPeekView
      )
  );

  // Every bar is measured against the longest one.
  const most = Math.max(1, ...(projectInsightsData ?? []).map((item) => Number(item.count)));

  return (
    <AnalyticsSectionWrapper title={`${t("workspace_analytics.project_insights")}`} subtitle={selectedDurationLabel}>
      {isLoadingProjectInsight ? (
        <ProjectInsightsLoader />
      ) : !projectInsightsData?.length ? (
        <EmptyStateCompact
          assetKey="unknown"
          rootClassName="py-10"
          title={t("workspace_empty_state.analytics_work_items.title")}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {projectInsightsData.map((item) => (
            <li key={item.key} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3 text-13">
              <span className="truncate text-secondary">{item.name}</span>
              <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-layer-1">
                <span
                  className="block h-full rounded-full bg-accent-primary"
                  style={{ width: `${(Number(item.count) / most) * 100}%` }}
                />
              </span>
              <span className="text-right text-primary tabular-nums">{item.count}</span>
            </li>
          ))}
        </ul>
      )}
    </AnalyticsSectionWrapper>
  );
});

export default ProjectInsights;
